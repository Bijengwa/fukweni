-- 10 Verification, reports, moderation, audit log, privacy requests

-- Verify an organization, a church, a leader, or a claim on an existing church page.
CREATE TABLE verification_requests (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind            text NOT NULL CHECK (kind IN ('organization','church','claim','leader')),
  unit_id         uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  subject_user_id uuid REFERENCES users(id) ON DELETE CASCADE,      -- for 'leader' and 'claim'
  requested_by    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  reviewer_unit_id uuid REFERENCES units(id) ON DELETE SET NULL,    -- the unit above that must decide; NULL = Fukweni staff
  status          text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  details         jsonb NOT NULL DEFAULT '{}'::jsonb,               -- RITA number, contact found, call notes
  decided_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  decided_at      timestamptz,
  reason          text,
  created_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verification_requests_queue_idx ON verification_requests(reviewer_unit_id, status);

CREATE TABLE verification_documents (
  request_id uuid NOT NULL REFERENCES verification_requests(id) ON DELETE CASCADE,
  media_id   uuid NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  doc_type   text NOT NULL CHECK (doc_type IN ('registration_certificate','letter','building_photo','id','other')),
  PRIMARY KEY (request_id, media_id)
);

-- Report button on posts, comments, answers, questions, messages, people and pages.
CREATE TABLE content_reports (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reporter_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  target_type  text NOT NULL CHECK (target_type IN ('post','comment','question','answer','message','user','unit','event')),
  target_id    uuid NOT NULL,
  reason       text NOT NULL CHECK (reason IN ('scam','hate','sexual','violence','fake_church','fake_leader','spam','other')),
  details      text,
  status       text NOT NULL DEFAULT 'open' CHECK (status IN ('open','actioned','dismissed')),
  handled_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  handled_at   timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX content_reports_open_idx ON content_reports(status, created_at) WHERE status = 'open';
CREATE INDEX content_reports_target_idx ON content_reports(target_type, target_id);

CREATE TABLE moderation_actions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  report_id    uuid REFERENCES content_reports(id) ON DELETE SET NULL,
  moderator_id uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  as_unit_id   uuid REFERENCES units(id) ON DELETE SET NULL,      -- church admin moderating its own page; NULL = Fukweni
  target_type  text NOT NULL,
  target_id    uuid NOT NULL,
  action       text NOT NULL CHECK (action IN ('hide','remove','restore','warn','suspend','unsuspend')),
  reason       text,
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Who did what, as which page, and when. Written by the API on every important action. Never edited.
CREATE TABLE audit_log (
  id             bigserial PRIMARY KEY,
  actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  as_unit_id     uuid REFERENCES units(id) ON DELETE SET NULL,
  action         text NOT NULL,        -- 'office.assign','unit.create','post.create_as_unit','money.record','verify.approve'
  target_type    text,
  target_id      uuid,
  details        jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address     text,
  session_id     uuid,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_unit_idx ON audit_log(as_unit_id, created_at DESC);
CREATE INDEX audit_log_actor_idx ON audit_log(actor_user_id, created_at DESC);
CREATE INDEX audit_log_target_idx ON audit_log(target_type, target_id);

CREATE OR REPLACE FUNCTION audit_log_no_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER audit_log_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION audit_log_no_change();

-- Personal Data Protection Act 2022: export and delete on request.
CREATE TABLE data_requests (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('export','delete')),
  status       text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','processing','done','rejected')),
  result_url   text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz
);

-- Helper: does a person hold a permission on a unit (through an office on that unit or on any unit above it).
CREATE OR REPLACE FUNCTION has_permission(p_user uuid, p_unit uuid, p_permission text) RETURNS boolean AS $$
  SELECT EXISTS (
    SELECT 1
      FROM office_holders h
      JOIN offices o           ON o.id = h.office_id AND o.archived_at IS NULL
      JOIN roles r             ON r.id = o.role_id
      JOIN role_permissions rp ON rp.role_id = r.id AND rp.permission_key = p_permission
      JOIN units holder_unit   ON holder_unit.id = o.unit_id
      JOIN units target        ON target.id = p_unit
     WHERE h.user_id = p_user
       AND h.ended_at IS NULL
       AND (
             holder_unit.id = target.id
          OR (r.covers_subtree AND target.path <@ holder_unit.path)
       )
  );
$$ LANGUAGE sql STABLE;
