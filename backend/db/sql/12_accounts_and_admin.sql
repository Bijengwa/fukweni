-- 12 Account deletion with a 30-day undo, and staff invite waiting period.
ALTER TABLE users ADD COLUMN deletion_requested_at timestamptz;
-- Who asked. Only a deletion the person asked for themselves can be undone by signing in again
-- (a teen cannot undo a deletion their parent asked for).
ALTER TABLE users ADD COLUMN deletion_requested_by uuid;
CREATE INDEX users_pending_deletion_idx ON users(deletion_requested_at) WHERE deletion_requested_at IS NOT NULL;

-- A new staff invite can only be used after a waiting period (owner alert window), unless it is the first owner.
ALTER TABLE staff_invites ADD COLUMN usable_after timestamptz NOT NULL DEFAULT now();
ALTER TABLE staff_invites ADD CONSTRAINT staff_invites_role_check
  CHECK (role IN ('owner','admin','verifier','moderator','support','finance_viewer','auditor'));

-- Guardians may pause a teen account.
ALTER TABLE guardian_links ADD COLUMN paused_at timestamptz;

-- When an account is deleted for good, foreign keys in the audit log and consent history are set to NULL.
-- Allow exactly that change; any other edit is still refused.
CREATE OR REPLACE FUNCTION audit_log_no_change() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND (NEW.actor_user_id IS NULL OR NEW.actor_user_id = OLD.actor_user_id)
     AND (NEW.as_unit_id IS NULL OR NEW.as_unit_id = OLD.as_unit_id)
     AND (to_jsonb(NEW) - 'actor_user_id' - 'as_unit_id') = (to_jsonb(OLD) - 'actor_user_id' - 'as_unit_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION user_consents_no_update() RETURNS trigger AS $$
BEGIN
  IF NEW.given_by_user_id IS NULL
     AND (to_jsonb(NEW) - 'given_by_user_id') = (to_jsonb(OLD) - 'given_by_user_id') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'user_consents rows are never edited; add a new row';
END;
$$ LANGUAGE plpgsql;
