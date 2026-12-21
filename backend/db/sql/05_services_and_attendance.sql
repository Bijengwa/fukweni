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
