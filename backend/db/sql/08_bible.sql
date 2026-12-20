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
