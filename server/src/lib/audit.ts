import type { Knex } from 'knex';

export type AuditEntry = {
  actorUserId?: string | null;
  asUnitId?: string | null;
  action: string;
  targetType?: string;
  targetId?: string;
  details?: Record<string, unknown>;
  ip?: string | null;
};

/** Append one row to audit_log. Pass the transaction so it commits together with the change. */
export async function audit(db: Knex | Knex.Transaction, e: AuditEntry): Promise<void> {
  await db('audit_log').insert({
    actor_user_id: e.actorUserId ?? null,
    as_unit_id: e.asUnitId ?? null,
    action: e.action,
    target_type: e.targetType ?? null,
    target_id: e.targetId ?? null,
    details: JSON.stringify(e.details ?? {}),
    ip: e.ip ?? null,
  });
}
