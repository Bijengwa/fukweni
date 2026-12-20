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
