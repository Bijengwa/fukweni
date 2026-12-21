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
