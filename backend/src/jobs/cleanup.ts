import type { Knex } from 'knex';

/** How long things are kept. These numbers match the Privacy Policy; change both together. */
export const RETENTION = {
  deletedAccountDays: 30, // undo window, then removed for good
  unfinishedAccountDays: 30, // sign-ups that never finished the profile, or teens never approved by a parent
  endedSessionDays: 30,
  loginEventMonths: 12,
  usedInviteDays: 30,
  attendanceMonths: 24, // who came to which service; the totals per service are not kept after this either
} as const;

export interface CleanupResult {
  deletedAccounts: number;
  unfinishedAccounts: number;
  failedDeletes: number;
  expiredGuardianLinks: number;
  sessions: number;
  loginEvents: number;
  invites: number;
  attendance: number;
}

const daysAgo = (n: number) => new Date(Date.now() - n * 86400_000);

async function removeUsers(db: Knex, ids: string[]): Promise<{ done: number; failed: number }> {
  let done = 0;
  let failed = 0;
  for (const id of ids) {
    try {
      await db('users').where({ id }).del();
      done += 1;
    } catch {
      failed += 1; // something still points at this person (for example a church they own); a person must look
    }
  }
  return { done, failed };
}

/** Daily clean-up. Safe to run more than once. */
export async function runCleanup(db: Knex): Promise<CleanupResult> {
  const notStaff = db('staff_members').select('user_id');

  const deleted = await db('users')
    .where({ status: 'deleted' })
    .andWhere('deletion_requested_at', '<', daysAgo(RETENTION.deletedAccountDays))
    .pluck('id');
  const a = await removeUsers(db, deleted);

  const unfinished = await db('users')
    .whereIn('account_stage', ['needs_profile', 'waiting_parent'])
    .andWhere('created_at', '<', daysAgo(RETENTION.unfinishedAccountDays))
    .whereNotIn('id', notStaff)
    .pluck('id');
  const b = await removeUsers(db, unfinished);

  const expiredGuardianLinks = await db('guardian_links')
    .where({ status: 'invited' })
    .andWhere('expires_at', '<', new Date())
    .update({ status: 'expired' });

  const sessions = await db('sessions')
    .where('revoked_at', '<', daysAgo(RETENTION.endedSessionDays))
    .orWhere('absolute_expires_at', '<', daysAgo(RETENTION.endedSessionDays))
    .orWhere('expires_at', '<', daysAgo(RETENTION.endedSessionDays))
    .del();

  const cutoff = new Date();
  cutoff.setUTCMonth(cutoff.getUTCMonth() - RETENTION.loginEventMonths);
  const loginEvents = await db('login_events').where('created_at', '<', cutoff).del();

  const invites = await db('staff_invites')
    .where(function used() {
      this.whereNotNull('used_at').orWhere('expires_at', '<', new Date());
    })
    .andWhere('created_at', '<', daysAgo(RETENTION.usedInviteDays))
    .del();

  const attendanceCutoff = new Date();
  attendanceCutoff.setUTCMonth(attendanceCutoff.getUTCMonth() - RETENTION.attendanceMonths);
  const attendance = await db('attendance').where('created_at', '<', attendanceCutoff).del();

  return {
    deletedAccounts: a.done,
    unfinishedAccounts: b.done,
    failedDeletes: a.failed + b.failed,
    expiredGuardianLinks,
    sessions,
    loginEvents,
    invites,
    attendance,
  };
}
