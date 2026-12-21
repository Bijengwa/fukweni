import type { Knex } from 'knex';

export type NotifyKind = 'comment' | 'answer' | 'join_approved' | 'join_declined' | 'mention';

/**
 * Save a notification for one person. It never tells anyone about their own action,
 * and it holds only a short kind, the other person's id and what it is about (no message text).
 * Failure to save a notification must never break the action that caused it, so errors are swallowed.
 */
export async function notify(
  db: Knex | Knex.Transaction,
  input: { userId: string; kind: NotifyKind; actorUserId?: string | null; actorUnitId?: string | null; targetType: 'post' | 'question' | 'unit'; targetId: string; name?: string },
): Promise<void> {
  if (input.actorUserId && input.actorUserId === input.userId) return;
  try {
    await db('notifications').insert({
      user_id: input.userId,
      kind: input.kind,
      actor_user_id: input.actorUserId ?? null,
      actor_unit_id: input.actorUnitId ?? null,
      target_type: input.targetType,
      target_id: input.targetId,
      data: input.name ? { name: input.name.slice(0, 120) } : {},
    });
  } catch {
    /* ignore */
  }
}
