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
