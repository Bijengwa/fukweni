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
