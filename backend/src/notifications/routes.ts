import { Router } from 'express';
import { z } from 'zod';
import type { Deps } from '../lib/deps.js';
import { requireAuth } from '../auth/middleware.js';
import { ADULT_AGE, ageInYears } from '../me/age.js';
import { toIsoDate } from '../me/dates.js';

const uuid = z.string().uuid();

/** Your own notifications: a list, an unread count, and marking them read. Nobody else can see them. */
export function notificationRoutes(deps: Deps): Router {
  const r = Router();

  r.get('/me/notifications', requireAuth, async (req, res) => {
    const rows = await deps.db('notifications as n')
      .leftJoin('handles as h', 'h.user_id', 'n.actor_user_id')
      .leftJoin('users as u', 'u.id', 'n.actor_user_id')
      .where('n.user_id', req.auth!.userId)
      .orderBy('n.created_at', 'desc')
      .limit(50)
      .select('n.id', 'n.kind', 'n.target_type', 'n.target_id', 'n.data', 'n.read_at', 'n.created_at', 'h.handle as actor_username', 'u.name as actor_name', 'u.birth_date as actor_birth');
    const unread = await deps.db('notifications').where({ user_id: req.auth!.userId }).whereNull('read_at').count<{ count: string }>('id as count').first();
    res.json({
      unread: Number(unread?.count ?? 0),
      items: rows.map((n) => ({
        id: n.id,
        kind: n.kind,
        targetType: n.target_type,
        targetId: n.target_id,
        name: (n.data as { name?: string } | null)?.name ?? null,
        actor: n.actor_username && n.actor_birth && ageInYears(toIsoDate(n.actor_birth)) >= ADULT_AGE ? { username: n.actor_username, name: n.actor_name } : null, // a teen is never named
        read: !!n.read_at,
        at: n.created_at,
      })),
    });
  });

  r.get('/me/notifications/count', requireAuth, async (req, res) => {
    const c = await deps.db('notifications').where({ user_id: req.auth!.userId }).whereNull('read_at').count<{ count: string }>('id as count').first();
    res.json({ unread: Number(c?.count ?? 0) });
  });

  r.post('/me/notifications/read', requireAuth, async (req, res) => {
    const body = z.strictObject({ ids: z.array(uuid).max(100).optional() }).parse(req.body ?? {});
    const q = deps.db('notifications').where({ user_id: req.auth!.userId }).whereNull('read_at');
    if (body.ids) q.whereIn('id', body.ids);
    await q.update({ read_at: new Date() });
    res.json({ ok: true });
  });

  return r;
}
