import { randomUUID } from 'node:crypto';

import { Router } from 'express';
import type { Knex } from 'knex';
import { z } from 'zod';

import { config } from '../config.js';
import { audit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { maskPhone } from '../lib/phone.js';
import { authOf, requireAuth } from '../middleware/auth.js';
import {
  activeAdminCount,
  adminRoleFor,
  canManageRole,
  canManageUnit,
  getUnit,
  hasRoleOnOrAbove,
  isPlatformAdmin,
  ROLES,
  roleFitsUnit,
  type Role,
  type Unit,
} from '../services/permissions.js';
import { phoneField } from './auth.js';

const label = (id: string) => `u${id.replace(/-/g, '')}`;

function publicUnit(u: Unit & { created_at?: Date }) {
  return {
    id: u.id,
    kind: u.kind,
    name: u.name,
    levelName: u.level_name,
    parentId: u.parent_id,
    organizationId: u.organization_id,
    status: u.status,
  };
}

export function unitsRouter(db: Knex) {
  const r = Router();
  r.use(requireAuth(db));

  /**
   * Create an organization, a level or a church.
   * - Pilot ("invite" mode): only Fukweni platform admins create organizations and independent
   *   churches. Org admins and supervisors add churches and levels inside their own tree.
   * - "open" mode: anyone may register an organization or an independent church; it stays
   *   pending until Fukweni verifies it, and the creator becomes its admin.
   */
  r.post('/', async (req, res) => {
    const { userId } = authOf(req);
    const body = z
      .object({
        kind: z.enum(['organization', 'level', 'church']),
        name: z.string().trim().min(2).max(160),
        parentId: z.string().uuid().optional(),
        levelName: z.string().trim().max(60).optional(),
      })
      .parse(req.body);

    const unit = await db.transaction(async (trx) => {
      const platform = await isPlatformAdmin(trx, userId);
      let parent: Unit | null = null;
      let status: Unit['status'] = 'pending';
      let creatorRole: Role | null = null;

      if (body.kind === 'organization') {
        if (body.parentId) throw new ApiError(400, 'invalid_input', 'An organization has no parent.');
        if (platform) status = 'verified';
        else if (config.registrationMode === 'open') creatorRole = 'org_admin';
        else throw new ApiError(403, 'invite_only', 'During the pilot, organizations are added by the Fukweni team.');
      } else if (body.parentId) {
        parent = await getUnit(trx, body.parentId);
        if (parent.kind === 'church') throw new ApiError(400, 'invalid_input', 'A church cannot have units under it.');
        const allowed =
          platform ||
          (await hasRoleOnOrAbove(trx, userId, parent.id, body.kind === 'level' ? ['org_admin'] : ['org_admin', 'supervisor']));
        if (!allowed) throw new ApiError(403, 'forbidden', 'You cannot add units here.');
        // Added by its own organization's leaders, so it is org-verified.
        status = parent.status === 'verified' ? 'verified' : 'pending';
      } else {
        if (body.kind === 'level') throw new ApiError(400, 'invalid_input', 'A level needs a parent.');
        // Independent church.
        if (platform) status = 'verified';
        else if (config.registrationMode === 'open') creatorRole = 'church_admin';
        else throw new ApiError(403, 'invite_only', 'During the pilot, churches are added by invitation.');
      }

      const id = randomUUID();
      const [u] = await trx('units')
        .insert({
          id,
          kind: body.kind,
          name: body.name,
          level_name: body.levelName ?? null,
          parent_id: parent?.id ?? null,
          path: parent ? `${parent.path}.${label(id)}` : label(id),
          organization_id: body.kind === 'organization' ? id : (parent?.organization_id ?? null),
          status,
          created_by: userId,
        })
        .returning('*');

      if (creatorRole) await trx('roles').insert({ user_id: userId, unit_id: id, role: creatorRole, granted_by: userId });
      await audit(trx, {
        actorUserId: userId,
        action: 'unit.create',
        targetType: 'unit',
        targetId: id,
        details: { kind: body.kind, parentId: parent?.id ?? null, status },
        ip: req.ip,
      });
      return u as Unit;
    });

    res.status(201).json({ unit: publicUnit(unit) });
  });

  r.get('/:id', async (req, res) => {
    const { userId } = authOf(req);
    const unit = await getUnit(db, req.params.id);
    const myRoles = await db('roles').where({ unit_id: unit.id, user_id: userId }).whereNull('revoked_at').pluck('role');
    res.json({
      unit: publicUnit(unit),
      myRoles,
      canManage: await canManageUnit(db, userId, unit),
      adminCount: adminRoleFor(unit.kind) ? await activeAdminCount(db, unit) : null,
    });
  });

  /**
   * Verify or reject a unit.
   * Organizations and independent churches: Fukweni platform admins.
   * Churches inside an organization: an org admin or supervisor above it.
   */
  r.post('/:id/verification', async (req, res) => {
    const { userId } = authOf(req);
    const { status } = z.object({ status: z.enum(['verified', 'rejected']) }).parse(req.body);
    const unit = await getUnit(db, req.params.id);
    const platform = await isPlatformAdmin(db, userId);
    const byOrg =
      !platform &&
      unit.parent_id !== null &&
      (await hasRoleOnOrAbove(db, userId, unit.parent_id, ['org_admin', 'supervisor']));
    if (!platform && !byOrg) throw new ApiError(403, 'forbidden', 'You cannot verify this.');

    await db.transaction(async (trx) => {
      await trx('units').where({ id: unit.id }).update({ status, updated_at: trx.fn.now() });
      await audit(trx, { actorUserId: userId, action: `unit.${status}`, targetType: 'unit', targetId: unit.id, ip: req.ip });
    });
    res.json({ unit: publicUnit({ ...unit, status }) });
  });

  /** People with roles here. Visible to the unit's managers. */
  r.get('/:id/roles', async (req, res) => {
    const { userId } = authOf(req);
    const unit = await getUnit(db, req.params.id);
    if (!(await canManageUnit(db, userId, unit))) throw new ApiError(403, 'forbidden', 'You cannot see this.');
    const rows = await db('roles as r')
      .join('users as u', 'u.id', 'r.user_id')
      .where('r.unit_id', unit.id)
      .whereNull('r.revoked_at')
      .orderBy('r.created_at')
      .select('r.id', 'r.role', 'r.created_at', 'u.id as user_id', 'u.name');
    res.json({ roles: rows.map((x) => ({ id: x.id, role: x.role, since: x.created_at, user: { id: x.user_id, name: x.name } })) });
  });

  /**
   * Remove a role. Managers can remove others; anyone can remove their own role (leave).
   * Two-admin rule: the last admin of a church or organization cannot be removed.
   */
  r.delete('/:id/roles/:roleId', async (req, res) => {
    const { userId } = authOf(req);
    await db.transaction(async (trx) => {
      const unit = await getUnit(trx, req.params.id);
      // Lock this unit's roles so two admins cannot remove each other at the same moment.
      await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', [`roles:${unit.id}`]);
      const role = await trx('roles').where({ id: req.params.roleId, unit_id: unit.id }).whereNull('revoked_at').first();
      if (!role) throw new ApiError(404, 'not_found', 'Role not found.');

      const self = role.user_id === userId;
      if (!self && !(await canManageRole(trx, userId, unit, role.role))) throw new ApiError(403, 'forbidden', 'You cannot remove this role.');

      if (role.role === adminRoleFor(unit.kind)) {
        const others = await trx('roles')
          .where({ unit_id: unit.id, role: role.role })
          .whereNull('revoked_at')
          .whereNot({ user_id: role.user_id })
          .first('id');
        if (!others) {
          throw new ApiError(409, 'last_admin', 'This is the last admin. Add another admin before removing this one.');
        }
      }

      await trx('roles').where({ id: role.id }).update({ revoked_at: trx.fn.now() });
      await audit(trx, {
        actorUserId: userId,
        asUnitId: unit.id,
        action: self ? 'role.leave' : 'role.remove',
        targetType: 'role',
        targetId: role.id,
        details: { role: role.role, userId: role.user_id },
        ip: req.ip,
      });
    });
    res.status(204).end();
  });

  /** Invite a person by phone number to a role. Expires after INVITE_DAYS (14). */
  r.post('/:id/invites', async (req, res) => {
    const { userId } = authOf(req);
    const body = z.object({ phone: phoneField, role: z.enum(ROLES as [Role, ...Role[]]) }).parse(req.body);
    const unit = await getUnit(db, req.params.id);
    if (!roleFitsUnit(body.role, unit.kind)) throw new ApiError(400, 'invalid_role', `A ${body.role} role does not fit a ${unit.kind}.`);
    if (!(await canManageRole(db, userId, unit, body.role))) throw new ApiError(403, 'forbidden', 'You cannot give this role.');

    const invite = await db.transaction(async (trx) => {
      const existingUser = await trx('users').where({ phone: body.phone }).first('id');
      if (existingUser) {
        const has = await trx('roles')
          .where({ user_id: existingUser.id, unit_id: unit.id, role: body.role })
          .whereNull('revoked_at')
          .first('id');
        if (has) throw new ApiError(409, 'already_has_role', 'This person already has that role.');
      }
      // Replace any open invite for the same person and role.
      await trx('invites')
        .where({ phone: body.phone, unit_id: unit.id, role: body.role })
        .whereNull('accepted_at')
        .whereNull('cancelled_at')
        .update({ cancelled_at: trx.fn.now(), cancelled_by: userId });

      const [inv] = await trx('invites')
        .insert({
          phone: body.phone,
          unit_id: unit.id,
          role: body.role,
          invited_by: userId,
          expires_at: new Date(Date.now() + config.inviteDays * 86400_000),
        })
        .returning('*');
      await audit(trx, {
        actorUserId: userId,
        asUnitId: unit.id,
        action: 'invite.create',
        targetType: 'invite',
        targetId: inv.id,
        details: { role: body.role, phone: maskPhone(body.phone) },
        ip: req.ip,
      });
      return inv;
    });
    res.status(201).json({ invite: { id: invite.id, phone: invite.phone, role: invite.role, expiresAt: invite.expires_at } });
  });

  r.get('/:id/invites', async (req, res) => {
    const { userId } = authOf(req);
    const unit = await getUnit(db, req.params.id);
    if (!(await canManageUnit(db, userId, unit))) throw new ApiError(403, 'forbidden', 'You cannot see this.');
    const rows = await db('invites')
      .where({ unit_id: unit.id })
      .whereNull('accepted_at')
      .whereNull('cancelled_at')
      .where('expires_at', '>', db.fn.now())
      .orderBy('created_at', 'desc');
    res.json({ invites: rows.map((i) => ({ id: i.id, phone: i.phone, role: i.role, expiresAt: i.expires_at })) });
  });

  return r;
}

export function invitesRouter(db: Knex) {
  const r = Router();
  r.use(requireAuth(db));

  /** Accept an invite sent to your own phone number. */
  r.post('/:id/accept', async (req, res) => {
    const { userId } = authOf(req);
    const result = await db.transaction(async (trx) => {
      const user = await trx('users').where({ id: userId }).first('phone');
      const inv = await trx('invites').where({ id: req.params.id }).forUpdate().first();
      if (!inv || inv.phone !== user.phone) throw new ApiError(404, 'not_found', 'Invite not found.');
      if (inv.cancelled_at) throw new ApiError(410, 'invite_cancelled', 'This invite was cancelled.');
      if (inv.accepted_at) throw new ApiError(410, 'invite_used', 'This invite was already used.');
      if (new Date(inv.expires_at) < new Date()) throw new ApiError(410, 'invite_expired', 'This invite has expired. Ask for a new one.');

      await trx('invites').where({ id: inv.id }).update({ accepted_at: trx.fn.now(), accepted_user_id: userId });
      const existing = await trx('roles')
        .where({ user_id: userId, unit_id: inv.unit_id, role: inv.role })
        .whereNull('revoked_at')
        .first('id');
      const roleId = existing
        ? existing.id
        : (await trx('roles').insert({ user_id: userId, unit_id: inv.unit_id, role: inv.role, granted_by: inv.invited_by }).returning('id'))[0].id;
      await audit(trx, {
        actorUserId: userId,
        asUnitId: inv.unit_id,
        action: 'invite.accept',
        targetType: 'role',
        targetId: roleId,
        details: { inviteId: inv.id, role: inv.role, invitedBy: inv.invited_by },
        ip: req.ip,
      });
      return { roleId, unitId: inv.unit_id, role: inv.role };
    });
    res.json(result);
  });

  /** Cancel an invite (the unit's managers, or the person who sent it). */
  r.delete('/:id', async (req, res) => {
    const { userId } = authOf(req);
    await db.transaction(async (trx) => {
      const inv = await trx('invites').where({ id: req.params.id }).forUpdate().first();
      if (!inv) throw new ApiError(404, 'not_found', 'Invite not found.');
      if (inv.accepted_at || inv.cancelled_at) throw new ApiError(410, 'invite_closed', 'This invite is already closed.');
      const unit = await getUnit(trx, inv.unit_id);
      if (inv.invited_by !== userId && !(await canManageRole(trx, userId, unit, inv.role))) {
        throw new ApiError(403, 'forbidden', 'You cannot cancel this invite.');
      }
      await trx('invites').where({ id: inv.id }).update({ cancelled_at: trx.fn.now(), cancelled_by: userId });
      await audit(trx, { actorUserId: userId, asUnitId: unit.id, action: 'invite.cancel', targetType: 'invite', targetId: inv.id, ip: req.ip });
    });
    res.status(204).end();
  });

  return r;
}
