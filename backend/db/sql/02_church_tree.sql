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
