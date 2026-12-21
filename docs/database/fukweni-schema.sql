-- 01 Core and login
-- Extensions, a shared updated_at trigger, people (users) and the login tables used by Better Auth.
-- Only people log in. Churches and organizations never have a password.

CREATE EXTENSION IF NOT EXISTS pgcrypto;   -- gen_random_uuid, digest
CREATE EXTENSION IF NOT EXISTS citext;     -- case-insensitive handles and emails
CREATE EXTENSION IF NOT EXISTS ltree;      -- the church tree path
CREATE EXTENSION IF NOT EXISTS postgis;    -- church location, near me, GPS attendance

CREATE OR REPLACE FUNCTION set_updated_at() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- People. Better Auth "user" model, mapped to this table (modelName: 'users', snake_case fields).
CREATE TABLE users (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name                  text NOT NULL,
  email                 citext NOT NULL UNIQUE,          -- Better Auth needs one; phone sign-up gets a temp email
  email_verified        boolean NOT NULL DEFAULT false,
  image                 text,                            -- profile photo URL
  phone_number          text UNIQUE,                     -- E.164, e.g. +255712345678
  phone_number_verified boolean NOT NULL DEFAULT false,
  bio                   text,
  cover_image           text,
  gender                text CHECK (gender IN ('male','female')),
  birth_date            date,
  language              text NOT NULL DEFAULT 'sw' CHECK (language IN ('sw','en')),
  status                text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','deleted')),
  is_staff              boolean NOT NULL DEFAULT false,  -- Fukweni staff (verification queue, moderation)
  last_login_at         timestamptz,                     -- recycled phone number check
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER users_updated BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth "session": one row per phone or browser.
CREATE TABLE sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token       text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  ip_address  text,
  user_agent  text,
  device_name text,
  fresh_otp_at timestamptz,          -- last OTP check, for "sudo mode" on dangerous actions
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TRIGGER sessions_updated BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth "account": login methods (phone now, Google or Apple later).
CREATE TABLE accounts (
  id                       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id                  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id               text NOT NULL,
  provider_id              text NOT NULL,
  access_token             text,
  refresh_token            text,
  id_token                 text,
  access_token_expires_at  timestamptz,
  refresh_token_expires_at timestamptz,
  scope                    text,
  password                 text,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider_id, account_id)
);
CREATE INDEX accounts_user_idx ON accounts(user_id);
CREATE TRIGGER accounts_updated BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth "verification": OTP codes (stored hashed), QR web login codes.
CREATE TABLE verifications (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  identifier  text NOT NULL,         -- phone number or QR id
  value       text NOT NULL,         -- hashed code
  expires_at  timestamptz NOT NULL,
  attempts    int NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verifications_identifier_idx ON verifications(identifier);
CREATE TRIGGER verifications_updated BEFORE UPDATE ON verifications FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Better Auth rate limits (per phone, device and IP), so bots cannot burn the SMS budget.
CREATE TABLE rate_limits (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  key          text NOT NULL UNIQUE,
  count        int NOT NULL DEFAULT 0,
  last_request bigint NOT NULL
);

-- Personal settings.
CREATE TABLE user_settings (
  user_id               uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  theme                 text NOT NULL DEFAULT 'system' CHECK (theme IN ('system','light','dark')),
  bible_version_code    text,                            -- e.g. 'KJV', 'ONMM'
  gps_attendance        boolean NOT NULL DEFAULT false,  -- off until the person turns it on
  hide_in_attendance    boolean NOT NULL DEFAULT false,
  notification_prefs    jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER user_settings_updated BEFORE UPDATE ON user_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Push notification tokens, one per device.
CREATE TABLE push_tokens (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id  uuid REFERENCES sessions(id) ON DELETE SET NULL,
  token       text NOT NULL UNIQUE,
  platform    text NOT NULL CHECK (platform IN ('android','ios','web')),
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX push_tokens_user_idx ON push_tokens(user_id);
-- 02 Church tree
-- One tree of "units" holds every organization, level (mkoa, wilaya, kata, diocese...), church, branch and group.
-- Each organization names its own levels. Examples:
--   Agape:   Agape (taifa) > Mkoa > Wilaya > Kata (sector) > Kanisa
--   TAG:     TAG > Region > District > Church > Branch
--   Catholic: Episcopal Conference > Archdiocese > Diocese > Parish > Outstation

-- Traditions drive worship day, Bible canon and filters.
CREATE TABLE traditions (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code         text NOT NULL UNIQUE,              -- 'catholic','lutheran','pentecostal','adventist','anglican',...
  name_en      text NOT NULL,
  name_sw      text NOT NULL,
  worship_day  smallint NOT NULL DEFAULT 0 CHECK (worship_day BETWEEN 0 AND 6),  -- 0 = Sunday, 6 = Saturday (Sabbath)
  canon        text NOT NULL DEFAULT 'protestant66' CHECK (canon IN ('protestant66','catholic73','orthodox')),
  created_at   timestamptz NOT NULL DEFAULT now()
);

-- Built-in level templates an organization can start from (Episcopal, Lutheran, Pentecostal, Agape, Adventist...).
CREATE TABLE level_templates (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code        text NOT NULL UNIQUE,
  name_en     text NOT NULL,
  name_sw     text NOT NULL
);
CREATE TABLE level_template_items (
  template_id uuid NOT NULL REFERENCES level_templates(id) ON DELETE CASCADE,
  depth       smallint NOT NULL CHECK (depth BETWEEN 1 AND 8),
  name_en     text NOT NULL,
  name_sw     text NOT NULL,
  unit_kind   text NOT NULL DEFAULT 'level' CHECK (unit_kind IN ('level','church','branch')),
  PRIMARY KEY (template_id, depth)
);

-- The tree. kind decides what extra table holds more details.
CREATE TABLE units (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind                 text NOT NULL CHECK (kind IN ('organization','level','church','branch','group','network')),
  parent_id            uuid REFERENCES units(id) ON DELETE RESTRICT,
  root_id              uuid REFERENCES units(id) ON DELETE RESTRICT,  -- top of this tree (the organization, or the independent church itself); set by trigger
  path                 ltree NOT NULL,                                -- set by trigger: root.child.grandchild
  depth                smallint NOT NULL DEFAULT 0,                   -- set by trigger; 0 = top
  level_definition_id  uuid,                                          -- FK added below: which named level this unit is (Mkoa, Kata...)
  tradition_id         uuid REFERENCES traditions(id),
  name                 text NOT NULL,
  short_name           text,
  bio                  text,
  photo                text,
  cover_image          text,
  phone                text,
  email                citext,
  website              text,
  verification_status  text NOT NULL DEFAULT 'unverified' CHECK (verification_status IN ('unverified','pending','verified','rejected','removed')),
  verified_by_unit_id  uuid REFERENCES units(id) ON DELETE SET NULL,  -- who verified it: the org/level above it, or null = Fukweni staff
  verified_at          timestamptz,
  visibility           text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','members','private')),
  created_by           uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  deleted_at           timestamptz,
  CHECK (parent_id IS NULL OR parent_id <> id),
  CHECK (kind <> 'organization' OR parent_id IS NULL),      -- an organization is always a top
  CHECK (kind <> 'level' OR parent_id IS NOT NULL),         -- a level always has a parent
  CHECK (kind <> 'group' OR parent_id IS NOT NULL)          -- a group lives inside a church or level
);
CREATE INDEX units_path_gist ON units USING gist (path);
CREATE INDEX units_parent_idx ON units(parent_id);
CREATE INDEX units_root_idx ON units(root_id);
CREATE INDEX units_kind_idx ON units(kind) WHERE deleted_at IS NULL;
CREATE INDEX units_name_idx ON units(lower(name));
CREATE TRIGGER units_updated BEFORE UPDATE ON units FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Keep path, depth and root_id right on insert and when a unit moves to a new parent.
CREATE OR REPLACE FUNCTION units_set_path() RETURNS trigger AS $$
DECLARE
  parent_path ltree;
  parent_root uuid;
  label text := replace(NEW.id::text, '-', '');
BEGIN
  IF NEW.parent_id IS NULL THEN
    NEW.path := text2ltree(label);
    NEW.root_id := NEW.id;
  ELSE
    SELECT path, root_id INTO parent_path, parent_root FROM units WHERE id = NEW.parent_id;
    IF parent_path IS NULL THEN
      RAISE EXCEPTION 'parent unit % not found', NEW.parent_id;
    END IF;
    IF TG_OP = 'UPDATE' AND parent_path <@ OLD.path THEN
      RAISE EXCEPTION 'a unit cannot move under itself';
    END IF;
    NEW.path := parent_path || text2ltree(label);
    NEW.root_id := parent_root;
  END IF;
  NEW.depth := nlevel(NEW.path) - 1;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER units_path_ins BEFORE INSERT ON units FOR EACH ROW EXECUTE FUNCTION units_set_path();
CREATE TRIGGER units_path_upd BEFORE UPDATE OF parent_id ON units FOR EACH ROW
  WHEN (OLD.parent_id IS DISTINCT FROM NEW.parent_id) EXECUTE FUNCTION units_set_path();

-- After a move, fix the path of everything under the moved unit. Members, posts and history stay.
CREATE OR REPLACE FUNCTION units_move_subtree() RETURNS trigger AS $$
BEGIN
  UPDATE units
     SET path    = NEW.path || subpath(path, nlevel(OLD.path)),
         depth   = nlevel(NEW.path || subpath(path, nlevel(OLD.path))) - 1,
         root_id = NEW.root_id
   WHERE path <@ OLD.path AND id <> NEW.id;
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER units_path_moved AFTER UPDATE OF parent_id ON units FOR EACH ROW
  WHEN (OLD.parent_id IS DISTINCT FROM NEW.parent_id) EXECUTE FUNCTION units_move_subtree();

-- The level names an organization chose (copied from a template, then renamed as it likes).
CREATE TABLE level_definitions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  depth            smallint NOT NULL CHECK (depth BETWEEN 1 AND 8),
  name_en          text NOT NULL,       -- 'Region', 'District', 'Sector'
  name_sw          text NOT NULL,       -- 'Mkoa', 'Wilaya', 'Kata'
  unit_kind        text NOT NULL DEFAULT 'level' CHECK (unit_kind IN ('level','church','branch')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, depth)
);
ALTER TABLE units ADD CONSTRAINT units_level_definition_fk
  FOREIGN KEY (level_definition_id) REFERENCES level_definitions(id) ON DELETE SET NULL;

-- One @handle namespace for people and pages (@bijengwa, @agape-kunduchi).
CREATE TABLE handles (
  handle      citext PRIMARY KEY CHECK (handle ~ '^[a-z0-9_.-]{3,30}$'),
  user_id     uuid UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  unit_id     uuid UNIQUE REFERENCES units(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CHECK ((user_id IS NULL) <> (unit_id IS NULL))
);

-- Extra details for churches and branches: place, map pin, geofence for attendance.
CREATE TABLE church_details (
  unit_id          uuid PRIMARY KEY REFERENCES units(id) ON DELETE CASCADE,
  location         geography(Point, 4326),
  geofence_radius_m int NOT NULL DEFAULT 60 CHECK (geofence_radius_m BETWEEN 10 AND 1000),
  address          text,
  region           text,     -- government region (mkoa) for search, not the church level
  district         text,
  ward             text,
  languages        text[] NOT NULL DEFAULT ARRAY['sw'],
  founded_year     smallint,
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX church_details_location_gist ON church_details USING gist (location);
CREATE TRIGGER church_details_updated BEFORE UPDATE ON church_details FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Extra details for groups: choir, youth, women, jumuiya ndogo, cell groups, Sabbath School class.
CREATE TABLE group_details (
  unit_id     uuid PRIMARY KEY REFERENCES units(id) ON DELETE CASCADE,
  group_type  text NOT NULL DEFAULT 'other' CHECK (group_type IN ('choir','youth','women','men','children','cell','jumuiya','sabbath_school','ushers','media','dance','prayer','other')),
  purpose     text,
  join_mode   text NOT NULL DEFAULT 'request' CHECK (join_mode IN ('open','request','invite')),
  can_post_publicly boolean NOT NULL DEFAULT false,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER group_details_updated BEFORE UPDATE ON group_details FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Weekly timetable (ratiba za ibada).
CREATE TABLE service_schedules (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id   uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  weekday     smallint NOT NULL CHECK (weekday BETWEEN 0 AND 6),
  name        text NOT NULL,                -- 'Ibada ya kwanza', 'Kesha', 'Sabbath School'
  start_time  time NOT NULL,
  end_time    time,
  language    text,
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX service_schedules_church_idx ON service_schedules(church_id);

-- Networks (CCT, CPCT) are units of kind 'network'. Members join without giving control.
CREATE TABLE network_members (
  network_id  uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  unit_id     uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  joined_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (network_id, unit_id)
);
-- 03 Roles, offices and people in churches
-- From the notes: the head (Askofu) or the IT person creates offices (Katibu, Mhazini, IT of Mkoa...),
-- gives each office a role (what it can do), then puts a person in it. Offices stay when people change.
--
-- Permission = one thing the server allows (code list, seeded below).
-- Role       = a named bundle of permissions. Built-in roles have organization_id NULL. An organization can make its own.
-- Title      = what the church calls the person (Askofu, Mchungaji, Katibu, Mhazini). Display only.
-- Office     = a seat on one unit: title + role. A role on a unit covers that unit and everything under it.

CREATE TABLE permissions (
  key          text PRIMARY KEY,         -- 'post.as_unit', 'units.create', 'roles.assign', 'money.record'
  area         text NOT NULL,            -- 'content','tree','people','money','attendance','admin'
  description  text NOT NULL,
  is_dangerous boolean NOT NULL DEFAULT false   -- needs a fresh OTP
);

CREATE TABLE roles (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid REFERENCES units(id) ON DELETE CASCADE,   -- NULL = built-in role for everyone
  key              text NOT NULL,          -- 'owner','admin','it','supervisor','treasurer','secretary','editor','usher','group_leader'
  name_en          text NOT NULL,
  name_sw          text NOT NULL,
  covers_subtree   boolean NOT NULL DEFAULT true,   -- false = this unit only (editor, usher)
  created_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX roles_key_uniq ON roles (COALESCE(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), key);

CREATE TABLE role_permissions (
  role_id         uuid NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
  permission_key  text NOT NULL REFERENCES permissions(key) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_key)
);

CREATE TABLE titles (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id  uuid REFERENCES units(id) ON DELETE CASCADE,   -- NULL = built-in title
  name_en          text NOT NULL,          -- 'Bishop', 'Pastor', 'Secretary', 'Treasurer'
  name_sw          text NOT NULL,          -- 'Askofu', 'Mchungaji', 'Katibu', 'Mhazini'
  is_clergy        boolean NOT NULL DEFAULT false,   -- shows a leader badge on posts and Q/A answers
  rank             smallint NOT NULL DEFAULT 100,    -- for sorting leaders on a page
  created_at       timestamptz NOT NULL DEFAULT now()
);

-- An office (seat) on a unit, e.g. "Mhazini wa Mkoa wa Dar es Salaam".
CREATE TABLE offices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id      uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  role_id      uuid NOT NULL REFERENCES roles(id) ON DELETE RESTRICT,
  title_id     uuid REFERENCES titles(id) ON DELETE SET NULL,
  name         text,                       -- optional custom name; else the title is shown
  is_head      boolean NOT NULL DEFAULT false,   -- the head of this unit (Askofu, Mchungaji kiongozi)
  max_holders  smallint NOT NULL DEFAULT 1 CHECK (max_holders >= 1),
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  archived_at  timestamptz
);
CREATE INDEX offices_unit_idx ON offices(unit_id);

-- Who sits in an office, and for how long. A row is never deleted: ended_at closes it (history).
CREATE TABLE office_holders (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  office_id   uuid NOT NULL REFERENCES offices(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  started_at  timestamptz NOT NULL DEFAULT now(),
  ended_at    timestamptz,
  granted_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  ended_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  CHECK (ended_at IS NULL OR ended_at >= started_at)
);
CREATE UNIQUE INDEX office_holders_active_uniq ON office_holders(office_id, user_id) WHERE ended_at IS NULL;
CREATE INDEX office_holders_user_active_idx ON office_holders(user_id) WHERE ended_at IS NULL;

-- Invite by phone number to an office (or as a member). Waits until the person signs up. Expires after 14 days.
CREATE TABLE invites (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_number  text NOT NULL,
  unit_id       uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  office_id     uuid REFERENCES offices(id) ON DELETE CASCADE,   -- NULL = invite to be a member
  invited_by    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  accepted_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  expires_at    timestamptz NOT NULL DEFAULT now() + interval '14 days',
  accepted_at   timestamptz,
  cancelled_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invites_phone_open_idx ON invites(phone_number) WHERE accepted_at IS NULL AND cancelled_at IS NULL;

-- Members of a church, branch or group. A person can belong to many; one church is primary.
CREATE TABLE memberships (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_id      uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  status       text NOT NULL DEFAULT 'active' CHECK (status IN ('pending','active','left','removed')),
  is_primary   boolean NOT NULL DEFAULT false,
  member_no    text,                    -- church's own card or envelope number
  joined_at    timestamptz NOT NULL DEFAULT now(),
  approved_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  left_at      timestamptz,
  UNIQUE (user_id, unit_id)
);
CREATE UNIQUE INDEX memberships_one_primary ON memberships(user_id) WHERE is_primary AND status = 'active';
CREATE INDEX memberships_unit_idx ON memberships(unit_id) WHERE status = 'active';

-- Life events a church records for a member (baptism, confirmation, wedding...).
CREATE TABLE sacrament_records (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid REFERENCES users(id) ON DELETE SET NULL,
  person_name  text,                   -- for people with no account
  unit_id      uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('baptism','confirmation','first_communion','wedding','dedication','funeral','other')),
  happened_on  date NOT NULL,
  officiant_user_id uuid REFERENCES users(id) ON DELETE SET NULL,
  notes        text,
  recorded_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR person_name IS NOT NULL)
);
CREATE INDEX sacrament_records_unit_idx ON sacrament_records(unit_id);

-- Follow people or pages.
CREATE TABLE follows (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  follower_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  followed_user_id  uuid REFERENCES users(id) ON DELETE CASCADE,
  followed_unit_id  uuid REFERENCES units(id) ON DELETE CASCADE,
  created_at        timestamptz NOT NULL DEFAULT now(),
  CHECK ((followed_user_id IS NULL) <> (followed_unit_id IS NULL)),
  CHECK (followed_user_id IS NULL OR followed_user_id <> follower_id)
);
CREATE UNIQUE INDEX follows_user_uniq ON follows(follower_id, followed_user_id) WHERE followed_user_id IS NOT NULL;
CREATE UNIQUE INDEX follows_unit_uniq ON follows(follower_id, followed_unit_id) WHERE followed_unit_id IS NOT NULL;
CREATE INDEX follows_followed_user_idx ON follows(followed_user_id);
CREATE INDEX follows_followed_unit_idx ON follows(followed_unit_id);

CREATE TABLE blocks (
  blocker_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  blocked_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (blocker_id, blocked_id),
  CHECK (blocker_id <> blocked_id)
);

-- Seed: permissions known to the code.
INSERT INTO permissions (key, area, description, is_dangerous) VALUES
 ('unit.edit',            'admin',      'Edit the page: name, photo, bio, contacts', false),
 ('unit.delete',          'admin',      'Delete the page', true),
 ('tree.create_child',    'tree',       'Create levels, churches and groups under this unit (e.g. IT creates a Mkoa)', false),
 ('tree.move',            'tree',       'Move a unit to another parent', true),
 ('tree.levels',          'tree',       'Change level names of the organization', false),
 ('roles.define',         'people',     'Create roles and titles for the organization', true),
 ('offices.manage',       'people',     'Create offices and put people in them (hire and remove)', true),
 ('members.manage',       'people',     'Approve, remove and import members', false),
 ('members.view',         'people',     'See the member list with contacts', false),
 ('verify.units',         'tree',       'Verify churches and leaders under this unit', true),
 ('post.as_unit',         'content',    'Post as the page', false),
 ('post.to_subtree',      'content',    'Send one post to every church under this unit', false),
 ('sermons.publish',      'content',    'Approve and publish sermons', false),
 ('events.manage',        'content',    'Create and edit events', false),
 ('comments.moderate',    'content',    'Hide comments on this page', false),
 ('services.run',         'attendance', 'Start and end services', false),
 ('attendance.record',    'attendance', 'Check people in and enter head counts', false),
 ('reports.view',         'attendance', 'See attendance and growth reports for this unit and below', false),
 ('money.record',         'money',      'Record offerings (sadaka, zaka) and pledges', false),
 ('money.view',           'money',      'See money reports', false),
 ('money.types',          'money',      'Name offering types and projects', false),
 ('money.payout',         'money',      'Change the payout account (needs a second approver)', true),
 ('plans.manage',         'content',    'Create church reading plans', false),
 ('audit.view',           'admin',      'See the audit log for this unit and below', false);

-- Seed: built-in roles. Organizations can copy and change them, or make their own.
INSERT INTO roles (key, name_en, name_sw, covers_subtree) VALUES
 ('owner',        'Owner',        'Mmiliki',            true),
 ('admin',        'Admin',        'Msimamizi wa mfumo', true),
 ('it',           'IT',           'TEHAMA',             true),
 ('supervisor',   'Supervisor',   'Msimamizi',          true),
 ('secretary',    'Secretary',    'Katibu',             true),
 ('treasurer',    'Treasurer',    'Mhazini',            true),
 ('editor',       'Editor',       'Mhariri',            false),
 ('usher',        'Usher',        'Mhudumu',            false),
 ('group_leader', 'Group leader', 'Kiongozi wa kikundi', false);

INSERT INTO role_permissions (role_id, permission_key)
SELECT r.id, p.key FROM roles r CROSS JOIN permissions p
 WHERE r.organization_id IS NULL AND (
   r.key = 'owner'
   OR (r.key = 'admin'      AND p.key NOT IN ('unit.delete','money.payout'))
   OR (r.key = 'it'         AND p.key IN ('tree.create_child','tree.levels','roles.define','offices.manage','members.manage','unit.edit'))
   OR (r.key = 'supervisor' AND p.key IN ('reports.view','post.to_subtree','verify.units','post.as_unit','members.view'))
   OR (r.key = 'secretary'  AND p.key IN ('members.manage','members.view','post.as_unit','events.manage','reports.view'))
   OR (r.key = 'treasurer'  AND p.key IN ('money.record','money.view','money.types'))
   OR (r.key = 'editor'     AND p.key IN ('post.as_unit','sermons.publish','events.manage','plans.manage'))
   OR (r.key = 'usher'      AND p.key IN ('services.run','attendance.record'))
   OR (r.key = 'group_leader' AND p.key IN ('post.as_unit','members.manage','events.manage','unit.edit'))
 );

INSERT INTO titles (name_en, name_sw, is_clergy, rank) VALUES
 ('Archbishop','Askofu Mkuu',true,10), ('Bishop','Askofu',true,20), ('Overseer','Mwangalizi',true,30),
 ('Priest','Padre',true,40), ('Pastor','Mchungaji',true,40), ('Evangelist','Mwinjilisti',true,50),
 ('Elder','Mzee wa Kanisa',true,60), ('Catechist','Katekista',true,60), ('Deacon','Shemasi',true,70),
 ('Secretary','Katibu',false,80), ('Treasurer','Mhazini',false,80), ('IT officer','Afisa TEHAMA',false,90),
 ('Choir leader','Kiongozi wa Kwaya',false,90), ('Youth leader','Kiongozi wa Vijana',false,90);
-- 04 Social posts, sermons and events
-- A post is always written by a real person (author_user_id). If they post "as" a church or group,
-- as_unit_id holds that page. The server checks the person holds 'post.as_unit' on it.

CREATE TABLE media_assets (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uploader_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind          text NOT NULL CHECK (kind IN ('image','video','audio','document')),
  storage       text NOT NULL DEFAULT 'r2' CHECK (storage IN ('r2','youtube','stream','external')),
  url           text NOT NULL,
  storage_key   text,
  mime_type     text,
  size_bytes    bigint,
  width         int,
  height        int,
  duration_s    int,
  thumbnail_url text,
  status        text NOT NULL DEFAULT 'ready' CHECK (status IN ('uploading','processing','ready','failed','removed')),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX media_assets_uploader_idx ON media_assets(uploader_id);

CREATE TABLE posts (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  as_unit_id       uuid REFERENCES units(id) ON DELETE CASCADE,        -- NULL = posted as the person
  kind             text NOT NULL CHECK (kind IN (
                     'text','photo','video','dance','music','testimony','prayer_request','devotion',
                     'announcement','event','sermon','live','celebration','condolence','project','bible_study')),
  title            text,
  body             text,
  visibility       text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','followers','members','private')),
  audience_unit_id uuid REFERENCES units(id) ON DELETE CASCADE,        -- for 'members': which church or group sees it
  to_subtree       boolean NOT NULL DEFAULT false,                     -- bishop sends to every church under audience_unit_id
  scripture_refs   text[] NOT NULL DEFAULT '{}',                       -- OSIS codes: {'JHN.3.16','PSA.23.1-PSA.23.6'}
  repost_of_id     uuid REFERENCES posts(id) ON DELETE SET NULL,
  status           text NOT NULL DEFAULT 'published' CHECK (status IN ('draft','pending_approval','published','hidden','removed')),
  approved_by      uuid REFERENCES users(id) ON DELETE SET NULL,       -- group posts that need a leader's OK
  comments_enabled boolean NOT NULL DEFAULT true,
  is_pinned        boolean NOT NULL DEFAULT false,
  reaction_count   int NOT NULL DEFAULT 0,
  comment_count    int NOT NULL DEFAULT 0,
  share_count      int NOT NULL DEFAULT 0,
  published_at     timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  CHECK (visibility <> 'members' OR audience_unit_id IS NOT NULL)
);
CREATE INDEX posts_feed_idx ON posts(published_at DESC) WHERE status = 'published' AND deleted_at IS NULL;
CREATE INDEX posts_author_idx ON posts(author_user_id, created_at DESC);
CREATE INDEX posts_unit_idx ON posts(as_unit_id, created_at DESC) WHERE as_unit_id IS NOT NULL;
CREATE INDEX posts_audience_idx ON posts(audience_unit_id) WHERE audience_unit_id IS NOT NULL;
CREATE INDEX posts_kind_idx ON posts(kind, published_at DESC);
CREATE INDEX posts_scripture_gin ON posts USING gin (scripture_refs);
CREATE TRIGGER posts_updated BEFORE UPDATE ON posts FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE post_media (
  post_id   uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  media_id  uuid NOT NULL REFERENCES media_assets(id) ON DELETE CASCADE,
  position  smallint NOT NULL DEFAULT 0,
  caption   text,
  PRIMARY KEY (post_id, media_id)
);

-- "AGAPE Kunduchi with Pastor Kiyeji": a post shown on more than one page.
CREATE TABLE post_collaborators (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id   uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id   uuid REFERENCES users(id) ON DELETE CASCADE,
  unit_id   uuid REFERENCES units(id) ON DELETE CASCADE,
  status    text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','accepted','declined')),
  CHECK ((user_id IS NULL) <> (unit_id IS NULL))
);
CREATE UNIQUE INDEX post_collab_user_uniq ON post_collaborators(post_id, user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX post_collab_unit_uniq ON post_collaborators(post_id, unit_id) WHERE unit_id IS NOT NULL;

CREATE TABLE post_mentions (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id   uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id   uuid REFERENCES users(id) ON DELETE CASCADE,
  unit_id   uuid REFERENCES units(id) ON DELETE CASCADE,
  CHECK ((user_id IS NULL) <> (unit_id IS NULL))
);
CREATE INDEX post_mentions_post_idx ON post_mentions(post_id);

CREATE TABLE hashtags (
  id    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tag   citext NOT NULL UNIQUE
);
CREATE TABLE post_hashtags (
  post_id    uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  hashtag_id uuid NOT NULL REFERENCES hashtags(id) ON DELETE CASCADE,
  PRIMARY KEY (post_id, hashtag_id)
);

CREATE TABLE comments (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id         uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  parent_id       uuid REFERENCES comments(id) ON DELETE CASCADE,    -- reply to a comment
  author_user_id  uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  as_unit_id      uuid REFERENCES units(id) ON DELETE SET NULL,
  body            text NOT NULL,
  scripture_refs  text[] NOT NULL DEFAULT '{}',
  status          text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','removed')),
  reaction_count  int NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  deleted_at      timestamptz
);
CREATE INDEX comments_post_idx ON comments(post_id, created_at);
CREATE TRIGGER comments_updated BEFORE UPDATE ON comments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Amen on posts, "Prayed" on prayer requests.
CREATE TABLE post_reactions (
  post_id    uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL DEFAULT 'amen' CHECK (kind IN ('amen','prayed','love')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE comment_reactions (
  comment_id uuid NOT NULL REFERENCES comments(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind       text NOT NULL DEFAULT 'amen' CHECK (kind IN ('amen','love')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (comment_id, user_id)
);
CREATE TABLE saved_posts (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  post_id    uuid NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, post_id)
);

-- Sermons. A sermon is shared to the feed through its post.
CREATE TABLE sermon_series (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id      uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  title        text NOT NULL,
  description  text,
  cover_media_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  starts_on    date,
  ends_on      date,
  created_by   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sermon_series_unit_idx ON sermon_series(unit_id);

CREATE TABLE sermon_series_follows (
  series_id  uuid NOT NULL REFERENCES sermon_series(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (series_id, user_id)
);

CREATE TABLE sermons (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id           uuid UNIQUE REFERENCES posts(id) ON DELETE SET NULL,
  unit_id           uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,   -- the church that owns it
  series_id         uuid REFERENCES sermon_series(id) ON DELETE SET NULL,
  part_no           smallint,
  title             text NOT NULL,
  preacher_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  preacher_name     text,                                                 -- guest preacher with no account
  preached_on       date NOT NULL,
  main_scripture    text,                                                 -- OSIS code
  summary           text,
  key_points        jsonb NOT NULL DEFAULT '[]'::jsonb,                   -- [{point, verses:[...]}]
  action_this_week  text,
  prayer            text,
  video_media_id    uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  audio_media_id    uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  video_url         text,                                                 -- YouTube link
  language          text,
  status            text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','published')),
  written_by        uuid REFERENCES users(id) ON DELETE SET NULL,          -- media team
  approved_by       uuid REFERENCES users(id) ON DELETE SET NULL,          -- pastor
  approved_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (preacher_user_id IS NOT NULL OR preacher_name IS NOT NULL),
  UNIQUE (series_id, part_no)
);
CREATE INDEX sermons_unit_idx ON sermons(unit_id, preached_on DESC);
CREATE INDEX sermons_preacher_idx ON sermons(preacher_user_id);
CREATE TRIGGER sermons_updated BEFORE UPDATE ON sermons FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Events: conferences, crusades, kesha, weddings, youth camps.
CREATE TABLE events (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id        uuid UNIQUE REFERENCES posts(id) ON DELETE SET NULL,
  unit_id        uuid REFERENCES units(id) ON DELETE CASCADE,          -- host page; NULL = a person's event
  created_by     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title          text NOT NULL,
  description    text,
  category       text NOT NULL DEFAULT 'other' CHECK (category IN ('conference','crusade','kesha','wedding','camp','concert','seminar','fundraiser','other')),
  starts_at      timestamptz NOT NULL,
  ends_at        timestamptz,
  place_name     text,
  location       geography(Point, 4326),
  cover_media_id uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  online_url     text,
  rsvp_enabled   boolean NOT NULL DEFAULT true,
  capacity       int,
  visibility     text NOT NULL DEFAULT 'public' CHECK (visibility IN ('public','members','private')),
  cancelled_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at IS NULL OR ends_at >= starts_at)
);
CREATE INDEX events_starts_idx ON events(starts_at);
CREATE INDEX events_unit_idx ON events(unit_id);
CREATE INDEX events_location_gist ON events USING gist (location);
CREATE TRIGGER events_updated BEFORE UPDATE ON events FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE event_rsvps (
  event_id   uuid NOT NULL REFERENCES events(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status     text NOT NULL CHECK (status IN ('going','maybe','not_going')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (event_id, user_id)
);
-- 05 Services and attendance
-- A service has no fixed length. It starts and ends when an usher taps Start and End.
-- When it ends, a member counts if they were inside the church area for at least 75% of it.

CREATE TABLE services (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id     uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  schedule_id   uuid REFERENCES service_schedules(id) ON DELETE SET NULL,
  sermon_id     uuid REFERENCES sermons(id) ON DELETE SET NULL,
  live_post_id  uuid REFERENCES posts(id) ON DELETE SET NULL,   -- live stream post, if any
  name          text NOT NULL,
  started_at    timestamptz NOT NULL,
  ended_at      timestamptz,
  started_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  ended_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  finalized_at  timestamptz,      -- attendance computed
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (ended_at IS NULL OR ended_at > started_at)
);
CREATE INDEX services_church_idx ON services(church_id, started_at DESC);
CREATE UNIQUE INDEX services_one_open_per_church ON services(church_id) WHERE ended_at IS NULL;

-- GPS presence while the service runs (only during service times, only if the person turned it on).
CREATE TABLE service_presence (
  service_id      uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  first_seen_at   timestamptz NOT NULL,
  last_seen_at    timestamptz NOT NULL,
  seconds_inside  int NOT NULL DEFAULT 0,
  PRIMARY KEY (service_id, user_id)
);

-- Final attendance per person (GPS 75% rule, or usher).
CREATE TABLE attendance (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_id   uuid NOT NULL REFERENCES services(id) ON DELETE CASCADE,
  user_id      uuid REFERENCES users(id) ON DELETE CASCADE,
  person_name  text,                       -- usher adds someone with no phone
  method       text NOT NULL CHECK (method IN ('gps','usher','self','qr')),
  percent_inside numeric(5,2),
  counted      boolean NOT NULL DEFAULT true,
  recorded_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR person_name IS NOT NULL)
);
CREATE UNIQUE INDEX attendance_user_uniq ON attendance(service_id, user_id) WHERE user_id IS NOT NULL;
CREATE INDEX attendance_user_idx ON attendance(user_id);

-- Numbers only (rural churches, outstations).
CREATE TABLE service_head_counts (
  service_id  uuid PRIMARY KEY REFERENCES services(id) ON DELETE CASCADE,
  men         int NOT NULL DEFAULT 0 CHECK (men >= 0),
  women       int NOT NULL DEFAULT 0 CHECK (women >= 0),
  youth       int NOT NULL DEFAULT 0 CHECK (youth >= 0),
  children    int NOT NULL DEFAULT 0 CHECK (children >= 0),
  visitors    int NOT NULL DEFAULT 0 CHECK (visitors >= 0),
  recorded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- First-time visitor card, for follow-up.
CREATE TABLE visitor_cards (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  church_id     uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  service_id    uuid REFERENCES services(id) ON DELETE SET NULL,
  user_id       uuid REFERENCES users(id) ON DELETE SET NULL,
  name          text NOT NULL,
  phone_number  text,
  area          text,
  prayer_need   text,
  wants_visit   boolean NOT NULL DEFAULT false,
  followed_up_by uuid REFERENCES users(id) ON DELETE SET NULL,
  followed_up_at timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX visitor_cards_church_idx ON visitor_cards(church_id, created_at DESC);
-- 06 Money (Mhazini)
-- Each church or organization names its own offering types (Zaka, Sadaka ya Hiari, Shukrani, Ujenzi...).
-- A type made on a unit is available to every church under it.
-- Amounts are whole numbers in the smallest unit of the currency (TZS: shillings). Never floats.
-- Money rows are never edited or deleted. A mistake is fixed with a new row that reverses it.

CREATE TABLE offering_types (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id     uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  code        text NOT NULL,                 -- 'zaka','hiari','shukrani','ujenzi'
  name_en     text NOT NULL,
  name_sw     text NOT NULL,
  category    text NOT NULL DEFAULT 'offering' CHECK (category IN ('tithe','offering','thanksgiving','project','pledge','other')),
  inherit_down boolean NOT NULL DEFAULT true, -- churches below can use it
  is_active   boolean NOT NULL DEFAULT true,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (unit_id, code)
);

-- Building fund and other projects with a goal.
CREATE TABLE projects (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id       uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  post_id       uuid REFERENCES posts(id) ON DELETE SET NULL,
  title         text NOT NULL,
  description   text,
  goal_amount   bigint CHECK (goal_amount > 0),
  currency      char(3) NOT NULL DEFAULT 'TZS',
  starts_on     date,
  ends_on       date,
  status        text NOT NULL DEFAULT 'active' CHECK (status IN ('active','completed','cancelled')),
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE pledges (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id          uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,
  person_name      text,
  offering_type_id uuid REFERENCES offering_types(id) ON DELETE RESTRICT,
  project_id       uuid REFERENCES projects(id) ON DELETE RESTRICT,
  amount           bigint NOT NULL CHECK (amount > 0),
  currency         char(3) NOT NULL DEFAULT 'TZS',
  due_on           date,
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open','fulfilled','cancelled')),
  recorded_by      uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (user_id IS NOT NULL OR person_name IS NOT NULL)
);

-- Where a verified church receives mobile money. A change needs a second person to approve.
CREATE TABLE payout_accounts (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id        uuid NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  provider       text NOT NULL CHECK (provider IN ('mpesa','airtel','mixx','halopesa','bank')),
  account_name   text NOT NULL,
  account_number text NOT NULL,
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','replaced','rejected')),
  requested_by   uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_by    uuid REFERENCES users(id) ON DELETE RESTRICT,
  approved_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (approved_by IS NULL OR approved_by <> requested_by)     -- two different people
);
CREATE UNIQUE INDEX payout_accounts_one_active ON payout_accounts(unit_id) WHERE status = 'active';

-- Mobile money payments made in the app (later phase).
CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payer_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  unit_id        uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  payout_account_id uuid REFERENCES payout_accounts(id) ON DELETE RESTRICT,
  provider       text NOT NULL CHECK (provider IN ('mpesa','airtel','mixx','halopesa','card')),
  phone_number   text,
  amount         bigint NOT NULL CHECK (amount > 0),
  fee_amount     bigint NOT NULL DEFAULT 0 CHECK (fee_amount >= 0),   -- Fukweni's small fee
  currency       char(3) NOT NULL DEFAULT 'TZS',
  provider_ref   text,
  idempotency_key text NOT NULL UNIQUE,
  status         text NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated','pending','succeeded','failed','refunded')),
  raw_response   jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX payments_provider_ref_uniq ON payments(provider, provider_ref) WHERE provider_ref IS NOT NULL;
CREATE TRIGGER payments_updated BEFORE UPDATE ON payments FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Every offering received, by cash (entered by the treasurer) or by mobile money (from payments).
CREATE TABLE contributions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id          uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,       -- church that received it
  offering_type_id uuid NOT NULL REFERENCES offering_types(id) ON DELETE RESTRICT,
  project_id       uuid REFERENCES projects(id) ON DELETE RESTRICT,
  pledge_id        uuid REFERENCES pledges(id) ON DELETE RESTRICT,
  service_id       uuid REFERENCES services(id) ON DELETE SET NULL,
  user_id          uuid REFERENCES users(id) ON DELETE SET NULL,               -- NULL = loose cash in the basket
  person_name      text,
  amount           bigint NOT NULL,                                            -- negative only for a reversal
  currency         char(3) NOT NULL DEFAULT 'TZS',
  method           text NOT NULL CHECK (method IN ('cash','mpesa','airtel','mixx','halopesa','bank','card','other')),
  payment_id       uuid UNIQUE REFERENCES payments(id) ON DELETE RESTRICT,
  reverses_id      uuid UNIQUE REFERENCES contributions(id) ON DELETE RESTRICT,
  receipt_no       text,
  received_on      date NOT NULL DEFAULT current_date,
  recorded_by      uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  note             text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  CHECK (amount <> 0),
  CHECK ((amount > 0) = (reverses_id IS NULL))
);
CREATE INDEX contributions_unit_idx ON contributions(unit_id, received_on DESC);
CREATE INDEX contributions_user_idx ON contributions(user_id) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX contributions_receipt_uniq ON contributions(unit_id, receipt_no) WHERE receipt_no IS NOT NULL;

CREATE OR REPLACE FUNCTION contributions_no_change() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'contributions cannot be changed or deleted; add a reversal row instead';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER contributions_append_only BEFORE UPDATE OR DELETE ON contributions
  FOR EACH ROW EXECUTE FUNCTION contributions_no_change();

-- Money a church sends up to its Kata, Wilaya, Mkoa or national office (e.g. a percentage of tithe).
CREATE TABLE remittances (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  from_unit_id  uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  to_unit_id    uuid NOT NULL REFERENCES units(id) ON DELETE RESTRICT,
  amount        bigint NOT NULL CHECK (amount > 0),
  currency      char(3) NOT NULL DEFAULT 'TZS',
  period_start  date NOT NULL,
  period_end    date NOT NULL,
  method        text NOT NULL CHECK (method IN ('cash','mpesa','airtel','mixx','halopesa','bank','other')),
  reference     text,
  sent_by       uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  confirmed_by  uuid REFERENCES users(id) ON DELETE RESTRICT,
  confirmed_at  timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (from_unit_id <> to_unit_id),
  CHECK (period_end >= period_start)
);
CREATE INDEX remittances_to_idx ON remittances(to_unit_id, period_start);
-- 07 Q/A
CREATE TABLE topics (
  id       uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code     text NOT NULL UNIQUE,     -- 'prayer','salvation','holy_spirit','sabbath','marriage'
  name_en  text NOT NULL,
  name_sw  text NOT NULL
);

CREATE TABLE questions (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_user_id   uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  is_anonymous     boolean NOT NULL DEFAULT false,      -- moderators still see the author
  audience         text NOT NULL DEFAULT 'public' CHECK (audience IN ('public','church','pastor')),
  audience_unit_id uuid REFERENCES units(id) ON DELETE CASCADE,   -- church for 'church' or 'pastor'
  pastor_user_id   uuid REFERENCES users(id) ON DELETE SET NULL,  -- for 'pastor' (private)
  from_post_id     uuid REFERENCES posts(id) ON DELETE SET NULL,  -- "Ask" button on a post
  title            text NOT NULL,
  body             text,
  scripture_refs   text[] NOT NULL DEFAULT '{}',
  status           text NOT NULL DEFAULT 'open' CHECK (status IN ('open','answered','closed','hidden','removed')),
  answer_count     int NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  deleted_at       timestamptz,
  CHECK (audience = 'public' OR audience_unit_id IS NOT NULL OR pastor_user_id IS NOT NULL)
);
CREATE INDEX questions_recent_idx ON questions(created_at DESC) WHERE deleted_at IS NULL;
CREATE INDEX questions_unit_idx ON questions(audience_unit_id);
CREATE TRIGGER questions_updated BEFORE UPDATE ON questions FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE question_topics (
  question_id uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  topic_id    uuid NOT NULL REFERENCES topics(id) ON DELETE CASCADE,
  PRIMARY KEY (question_id, topic_id)
);

CREATE TABLE answers (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  question_id        uuid NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  author_user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body               text NOT NULL,
  scripture_refs     text[] NOT NULL DEFAULT '{}',
  -- Snapshot at answer time, so "Priest · Catholic" stays true even if the person moves later.
  title_snapshot     text,
  church_unit_id     uuid REFERENCES units(id) ON DELETE SET NULL,
  tradition_id       uuid REFERENCES traditions(id) ON DELETE SET NULL,
  is_leader          boolean NOT NULL DEFAULT false,
  is_helpful         boolean NOT NULL DEFAULT false,      -- marked by the asker
  score              int NOT NULL DEFAULT 0,
  status             text NOT NULL DEFAULT 'visible' CHECK (status IN ('visible','hidden','removed')),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX answers_question_idx ON answers(question_id, is_helpful DESC, score DESC);
CREATE TRIGGER answers_updated BEFORE UPDATE ON answers FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE answer_votes (
  answer_id  uuid NOT NULL REFERENCES answers(id) ON DELETE CASCADE,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  value      smallint NOT NULL CHECK (value IN (-1, 1)),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (answer_id, user_id)
);
-- 08 Bible, reading plans, quiz, streaks, "How is your heart today?"
-- Bible text itself is bundled in the app (offline). The database keeps only what people do with it.
-- Verse references use OSIS-style codes: book 'JHN', chapter 3, verse 16.

CREATE TABLE bible_versions (
  code          text PRIMARY KEY,           -- 'KJV','WEB','ONMM','SUV'
  name          text NOT NULL,
  language      text NOT NULL,
  canon         text NOT NULL DEFAULT 'protestant66' CHECK (canon IN ('protestant66','catholic73','orthodox')),
  license       text NOT NULL,              -- 'public_domain','cc_by_sa','licensed'
  source        text NOT NULL DEFAULT 'bundled' CHECK (source IN ('bundled','api_bible')),
  api_bible_id  text,
  has_audio     boolean NOT NULL DEFAULT false,
  is_active     boolean NOT NULL DEFAULT true
);

CREATE TABLE highlights (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  version_code text REFERENCES bible_versions(code) ON DELETE SET NULL,
  book         text NOT NULL,
  chapter      smallint NOT NULL,
  verse_start  smallint NOT NULL,
  verse_end    smallint NOT NULL,
  color        text NOT NULL DEFAULT 'yellow',
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (verse_end >= verse_start)
);
CREATE INDEX highlights_user_idx ON highlights(user_id, book, chapter);

CREATE TABLE bookmarks (
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book       text NOT NULL,
  chapter    smallint NOT NULL,
  verse      smallint NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, book, chapter, verse)
);

CREATE TABLE verse_notes (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book        text NOT NULL,
  chapter     smallint NOT NULL,
  verse_start smallint NOT NULL,
  verse_end   smallint NOT NULL,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verse_notes_user_idx ON verse_notes(user_id, book, chapter);
CREATE TRIGGER verse_notes_updated BEFORE UPDATE ON verse_notes FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Counts for "most read this week" (my church, everyone, people I follow).
CREATE TABLE verse_views (
  id         bigserial PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book       text NOT NULL,
  chapter    smallint NOT NULL,
  verse      smallint NOT NULL,
  kind       text NOT NULL DEFAULT 'read' CHECK (kind IN ('read','share','image')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX verse_views_recent_idx ON verse_views(created_at, book, chapter, verse);

CREATE TABLE reading_plans (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id       uuid REFERENCES units(id) ON DELETE CASCADE,       -- NULL = Fukweni plan; else "From church"
  series_id     uuid REFERENCES sermon_series(id) ON DELETE SET NULL,
  title         text NOT NULL,
  description   text,
  days_count    smallint NOT NULL CHECK (days_count > 0),
  language      text,
  created_by    uuid REFERENCES users(id) ON DELETE SET NULL,
  is_published  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reading_plan_days (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id   uuid NOT NULL REFERENCES reading_plans(id) ON DELETE CASCADE,
  day_no    smallint NOT NULL CHECK (day_no > 0),
  readings  text[] NOT NULL,       -- {'GEN.1','GEN.2','PSA.1'}
  devotion  text,
  UNIQUE (plan_id, day_no)
);

-- A person in a plan. read_with_unit_id = reading together with a church or group.
CREATE TABLE plan_enrollments (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id           uuid NOT NULL REFERENCES reading_plans(id) ON DELETE CASCADE,
  user_id           uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  read_with_unit_id uuid REFERENCES units(id) ON DELETE SET NULL,
  started_on        date NOT NULL DEFAULT current_date,
  completed_at      timestamptz,
  left_at           timestamptz,
  UNIQUE (plan_id, user_id)
);

-- Quiz before "mark as read": 3 questions per chapter.
CREATE TABLE quiz_questions (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book          text NOT NULL,
  chapter       smallint NOT NULL,
  language      text NOT NULL DEFAULT 'sw',
  question      text NOT NULL,
  options       jsonb NOT NULL,        -- ["...","...","...","..."]
  correct_index smallint NOT NULL,
  verse_ref     text,
  is_active     boolean NOT NULL DEFAULT true
);
CREATE INDEX quiz_questions_chapter_idx ON quiz_questions(book, chapter, language);

-- A chapter counts as read only when the quiz is passed.
CREATE TABLE chapter_reads (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  book           text NOT NULL,
  chapter        smallint NOT NULL,
  version_code   text REFERENCES bible_versions(code) ON DELETE SET NULL,
  enrollment_id  uuid REFERENCES plan_enrollments(id) ON DELETE SET NULL,
  plan_day_id    uuid REFERENCES reading_plan_days(id) ON DELETE SET NULL,
  score          smallint NOT NULL,
  total          smallint NOT NULL DEFAULT 3,
  passed         boolean NOT NULL,
  answers        jsonb,
  read_on        date NOT NULL DEFAULT current_date,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX chapter_reads_user_idx ON chapter_reads(user_id, read_on DESC);

CREATE TABLE reading_streaks (
  user_id        uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  current_days   int NOT NULL DEFAULT 0,
  longest_days   int NOT NULL DEFAULT 0,
  last_read_on   date
);

-- "How is your heart today?"
CREATE TABLE feelings (
  code     text PRIMARY KEY,        -- 'joyful','grateful','anxious','sad','lonely','afraid'
  name_en  text NOT NULL,
  name_sw  text NOT NULL,
  emoji    text
);
CREATE TABLE feeling_verses (
  feeling_code text NOT NULL REFERENCES feelings(code) ON DELETE CASCADE,
  verse_ref    text NOT NULL,
  PRIMARY KEY (feeling_code, verse_ref)
);
CREATE TABLE heart_entries (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  feeling_code  text NOT NULL REFERENCES feelings(code) ON DELETE RESTRICT,
  body          text,
  audience      text NOT NULL DEFAULT 'journal' CHECK (audience IN ('journal','prayer_team','pastor')),  -- private by default
  unit_id       uuid REFERENCES units(id) ON DELETE SET NULL,     -- the church that should pray
  is_anonymous  boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (audience = 'journal' OR unit_id IS NOT NULL)
);
CREATE INDEX heart_entries_user_idx ON heart_entries(user_id, created_at DESC);
CREATE INDEX heart_entries_unit_idx ON heart_entries(unit_id) WHERE audience <> 'journal';
-- 09 Private messages and notifications

-- Direct chats, "talk to my pastor privately", and group chats for a church group.
CREATE TABLE conversations (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL DEFAULT 'direct' CHECK (kind IN ('direct','group','pastoral')),
  unit_id     uuid REFERENCES units(id) ON DELETE CASCADE,   -- pastoral: the church; group: the group
  title       text,
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  last_message_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE conversation_members (
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  as_unit_id      uuid REFERENCES units(id) ON DELETE SET NULL,   -- pastor answering as the church
  last_read_at    timestamptz,
  muted           boolean NOT NULL DEFAULT false,
  joined_at       timestamptz NOT NULL DEFAULT now(),
  left_at         timestamptz,
  PRIMARY KEY (conversation_id, user_id)
);
CREATE INDEX conversation_members_user_idx ON conversation_members(user_id);

CREATE TABLE messages (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_id       uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body            text,
  media_id        uuid REFERENCES media_assets(id) ON DELETE SET NULL,
  scripture_refs  text[] NOT NULL DEFAULT '{}',
  reply_to_id     uuid REFERENCES messages(id) ON DELETE SET NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  edited_at       timestamptz,
  deleted_at      timestamptz,
  CHECK (body IS NOT NULL OR media_id IS NOT NULL)
);
CREATE INDEX messages_conversation_idx ON messages(conversation_id, created_at DESC);

-- In-app notifications. target_type + target_id point at any row (post, comment, event, invite...).
CREATE TABLE notifications (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind           text NOT NULL,          -- 'reaction','comment','mention','follow','invite','event_reminder','church_notice','sermon_new_part',...
  actor_user_id  uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_unit_id  uuid REFERENCES units(id) ON DELETE SET NULL,
  target_type    text,
  target_id      uuid,
  data           jsonb NOT NULL DEFAULT '{}'::jsonb,
  read_at        timestamptz,
  pushed_at      timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_idx ON notifications(user_id, created_at DESC);
CREATE INDEX notifications_unread_idx ON notifications(user_id) WHERE read_at IS NULL;

-- SMS sent to members without smartphones (Africa's Talking).
CREATE TABLE sms_messages (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  unit_id       uuid REFERENCES units(id) ON DELETE SET NULL,
  sent_by       uuid REFERENCES users(id) ON DELETE SET NULL,
  phone_number  text NOT NULL,
  body          text NOT NULL,
  purpose       text NOT NULL CHECK (purpose IN ('otp','notice','reminder','receipt')),
  provider_ref  text,
  status        text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued','sent','delivered','failed')),
  cost_amount   bigint,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sms_messages_unit_idx ON sms_messages(unit_id, created_at DESC);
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
