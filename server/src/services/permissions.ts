import type { Knex } from 'knex';

import { ApiError } from '../lib/errors.js';

export type Role = 'org_admin' | 'supervisor' | 'church_admin' | 'editor' | 'usher' | 'leader';
export const ROLES: Role[] = ['org_admin', 'supervisor', 'church_admin', 'editor', 'usher', 'leader'];

export type Unit = {
  id: string;
  kind: 'organization' | 'level' | 'church';
  parent_id: string | null;
  path: string;
  organization_id: string | null;
  name: string;
  level_name: string | null;
  status: 'pending' | 'verified' | 'rejected';
};

export async function getUnit(db: Knex | Knex.Transaction, id: string): Promise<Unit> {
  const u = await db('units').where({ id }).first();
  if (!u) throw new ApiError(404, 'not_found', 'Church or organization not found.');
  return u;
}

/** Does the user hold one of these roles on this unit or on any unit above it? Roles flow down the tree. */
export async function hasRoleOnOrAbove(
  db: Knex | Knex.Transaction,
  userId: string,
  unitId: string,
  roles: Role[],
): Promise<boolean> {
  const row = await db('roles as r')
    .join('units as ru', 'ru.id', 'r.unit_id')
    .join('units as t', db.raw('t.path <@ ru.path'))
    .where('t.id', unitId)
    .where('r.user_id', userId)
    .whereNull('r.revoked_at')
    .whereIn('r.role', roles)
    .first('r.id');
  return !!row;
}

export async function isPlatformAdmin(db: Knex | Knex.Transaction, userId: string): Promise<boolean> {
  const u = await db('users').where({ id: userId }).first('is_platform_admin');
  return !!u?.is_platform_admin;
}

/** Which roles can exist on which kind of unit. */
export function roleFitsUnit(role: Role, kind: Unit['kind']): boolean {
  if (role === 'org_admin') return kind === 'organization';
  if (role === 'supervisor') return kind === 'organization' || kind === 'level';
  return kind === 'church';
}

/** The admin role that the two-admin rule protects, per kind of unit. */
export function adminRoleFor(kind: Unit['kind']): Role | null {
  if (kind === 'organization') return 'org_admin';
  if (kind === 'church') return 'church_admin';
  return null;
}

/**
 * Can this user give (or take away) `role` on `unit`?
 * - org_admin / supervisor: an org admin on or above the unit.
 * - church roles: the church's admin, or an org admin / supervisor above it.
 * Fukweni platform admins can do everything.
 */
export async function canManageRole(db: Knex | Knex.Transaction, userId: string, unit: Unit, role: Role): Promise<boolean> {
  if (await isPlatformAdmin(db, userId)) return true;
  if (role === 'org_admin' || role === 'supervisor') return hasRoleOnOrAbove(db, userId, unit.id, ['org_admin']);
  return hasRoleOnOrAbove(db, userId, unit.id, ['church_admin', 'org_admin', 'supervisor']);
}

/** Can this user manage the unit itself (edit, add levels, see invites)? */
export async function canManageUnit(db: Knex | Knex.Transaction, userId: string, unit: Unit): Promise<boolean> {
  if (await isPlatformAdmin(db, userId)) return true;
  const roles: Role[] = unit.kind === 'church' ? ['church_admin', 'org_admin', 'supervisor'] : ['org_admin'];
  return hasRoleOnOrAbove(db, userId, unit.id, roles);
}

export async function activeAdminCount(db: Knex | Knex.Transaction, unit: Unit): Promise<number> {
  const role = adminRoleFor(unit.kind);
  if (!role) return 0;
  const row = await db('roles')
    .where({ unit_id: unit.id, role })
    .whereNull('revoked_at')
    .countDistinct<{ count: string }>({ count: 'user_id' })
    .first();
  return Number(row?.count ?? 0);
}
