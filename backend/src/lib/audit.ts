import type { Request } from 'express';
import type { Knex } from 'knex';

/** Append-only record of who did what. The database refuses edits and deletes on audit_log. */
export async function audit(
  db: Knex,
  req: Request,
  entry: { actorUserId: string | null; action: string; targetType?: string; targetId?: string | null; details?: Record<string, unknown> },
): Promise<void> {
  await db('audit_log').insert({
    actor_user_id: entry.actorUserId,
    action: entry.action,
    target_type: entry.targetType ?? null,
    target_id: entry.targetId ?? null,
    details: entry.details ?? {},
    ip_address: req.ip ?? null,
    session_id: req.auth?.sessionId ?? req.staff?.sessionId ?? null,
  });
}
