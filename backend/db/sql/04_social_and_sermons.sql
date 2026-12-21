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
