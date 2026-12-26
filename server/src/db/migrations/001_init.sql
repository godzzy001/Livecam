-- ============================================================
-- Venox Insurance — initial schema (PostgreSQL / PGlite)
-- All money is stored in integer cents. PII columns are encrypted
-- application-side with AES-256-GCM; lookups use blind indexes.
-- ============================================================

CREATE TABLE IF NOT EXISTS schema_migrations (
  version     text PRIMARY KEY,
  applied_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id                  uuid PRIMARY KEY,
  role                text NOT NULL DEFAULT 'customer'
                        CHECK (role IN ('customer', 'support_agent', 'admin')),
  name                text NOT NULL,
  email_enc           text NOT NULL,
  email_hash          text NOT NULL UNIQUE,
  password_hash       text NOT NULL,
  phone_enc           text,
  dob_enc             text,
  address_enc         text,
  avatar              text,
  kyc_status          text NOT NULL DEFAULT 'Pending'
                        CHECK (kyc_status IN ('Pending', 'Verified', 'Rejected')),
  member_since        text NOT NULL,
  email_verified_at   timestamptz,
  mfa_enabled         boolean NOT NULL DEFAULT false,
  mfa_secret_enc      text,
  mfa_pending_enc     text,
  mfa_last_counter    integer,
  mfa_enabled_at      timestamptz,
  failed_login_count  integer NOT NULL DEFAULT 0,
  locked_until        timestamptz,
  password_changed_at timestamptz NOT NULL DEFAULT now(),
  stripe_customer_id  text,
  disabled            boolean NOT NULL DEFAULT false,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS users_role_idx ON users (role);
CREATE INDEX IF NOT EXISTS users_created_idx ON users (created_at DESC);

CREATE TABLE IF NOT EXISTS user_settings (
  user_id       uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  push          boolean NOT NULL DEFAULT true,
  email         boolean NOT NULL DEFAULT true,
  sms           boolean NOT NULL DEFAULT false,
  marketing     boolean NOT NULL DEFAULT false,
  biometric     boolean NOT NULL DEFAULT true,
  auto_renew    boolean NOT NULL DEFAULT true,
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  id             uuid PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  secret_hash    text NOT NULL,
  csrf_hash      text NOT NULL,
  family_id      uuid NOT NULL,
  rotated_from   uuid,
  replaced_by    uuid,
  user_agent     text,
  ip             text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  last_used_at   timestamptz NOT NULL DEFAULT now(),
  expires_at     timestamptz NOT NULL,
  revoked_at     timestamptz,
  revoked_reason text
);
CREATE INDEX IF NOT EXISTS sessions_user_idx ON sessions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS sessions_family_idx ON sessions (family_id);
CREATE INDEX IF NOT EXISTS sessions_expiry_idx ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS one_time_tokens (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose     text NOT NULL CHECK (purpose IN ('password_reset', 'email_verify')),
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  used_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS one_time_tokens_user_idx ON one_time_tokens (user_id, purpose);

CREATE TABLE IF NOT EXISTS plans (
  id               text PRIMARY KEY,
  name             text NOT NULL,
  short_name       text NOT NULL,
  tagline          text NOT NULL,
  icon             text NOT NULL,
  tone             text NOT NULL,
  price_cents      integer NOT NULL CHECK (price_cents >= 0),
  monthly_cents    integer NOT NULL CHECK (monthly_cents >= 0),
  coverage_cents   integer NOT NULL CHECK (coverage_cents >= 0),
  deductible_cents integer NOT NULL DEFAULT 0 CHECK (deductible_cents >= 0),
  rating           numeric(2,1) NOT NULL DEFAULT 0,
  reviews          integer NOT NULL DEFAULT 0,
  popular          boolean NOT NULL DEFAULT false,
  about            text NOT NULL,
  covers           jsonb NOT NULL DEFAULT '[]'::jsonb,
  excludes         jsonb NOT NULL DEFAULT '[]'::jsonb,
  addons           jsonb NOT NULL DEFAULT '[]'::jsonb,
  active           boolean NOT NULL DEFAULT true,
  sort_order       integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS policies (
  id                    text PRIMARY KEY,
  user_id               uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id               text NOT NULL REFERENCES plans(id),
  holder                text NOT NULL,
  ref                   text NOT NULL,
  status                text NOT NULL DEFAULT 'active'
                          CHECK (status IN ('active', 'expired', 'cancelled')),
  purchased_at          date NOT NULL,
  expires_at            date NOT NULL,
  premium_cents         integer NOT NULL CHECK (premium_cents >= 0),
  coverage_cents        integer NOT NULL CHECK (coverage_cents >= 0),
  deductible_cents      integer NOT NULL DEFAULT 0,
  third_party_validity  text,
  payment_method_label  text,
  auto_renew            boolean NOT NULL DEFAULT true,
  term                  text NOT NULL DEFAULT 'Annual'
                          CHECK (term IN ('Monthly', 'Annual')),
  claims_count          integer NOT NULL DEFAULT 0,
  addons                jsonb NOT NULL DEFAULT '[]'::jsonb,
  cancelled_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS policies_user_idx ON policies (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS policies_status_idx ON policies (status);

CREATE TABLE IF NOT EXISTS claims (
  id             text PRIMARY KEY,
  user_id        uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  policy_id      text NOT NULL REFERENCES policies(id) ON DELETE RESTRICT,
  plan_id        text NOT NULL,
  type           text NOT NULL,
  title          text NOT NULL,
  description    text NOT NULL,
  incident_date  date NOT NULL,
  amount_cents   integer NOT NULL CHECK (amount_cents > 0),
  status         text NOT NULL DEFAULT 'Submitted'
                   CHECK (status IN ('Submitted', 'Verification', 'Assessment',
                                     'Settlement', 'Paid', 'Withdrawn')),
  priority       text NOT NULL DEFAULT 'Standard'
                   CHECK (priority IN ('Standard', 'Express')),
  adjuster       text NOT NULL DEFAULT 'Being assigned',
  docs           integer NOT NULL DEFAULT 0,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS claims_user_idx ON claims (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS claims_policy_idx ON claims (policy_id);
CREATE INDEX IF NOT EXISTS claims_status_idx ON claims (status);

CREATE TABLE IF NOT EXISTS claim_timeline (
  id          text PRIMARY KEY,
  claim_id    text NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  step_order  integer NOT NULL,
  label       text NOT NULL,
  date_label  text NOT NULL,
  done        boolean NOT NULL DEFAULT false,
  note        text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (claim_id, step_order)
);

CREATE TABLE IF NOT EXISTS claim_documents (
  id          uuid PRIMARY KEY,
  claim_id    text NOT NULL REFERENCES claims(id) ON DELETE CASCADE,
  name        text NOT NULL,
  mime        text NOT NULL,
  size_bytes  integer NOT NULL DEFAULT 0,
  storage_key text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS claim_documents_claim_idx ON claim_documents (claim_id);

CREATE TABLE IF NOT EXISTS transactions (
  id                  text PRIMARY KEY,
  user_id             uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  policy_id           text REFERENCES policies(id) ON DELETE SET NULL,
  intent_id           uuid,
  kind                text NOT NULL DEFAULT 'purchase'
                        CHECK (kind IN ('purchase', 'renewal', 'refund')),
  title               text NOT NULL,
  amount_cents        integer NOT NULL CHECK (amount_cents >= 0),
  currency            text NOT NULL DEFAULT 'usd',
  method              text NOT NULL,
  status              text NOT NULL DEFAULT 'Pending'
                        CHECK (status IN ('Pending', 'Paid', 'Failed', 'Refunded')),
  provider            text,
  provider_payment_id text,
  failure_reason      text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS transactions_user_idx ON transactions (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS transactions_policy_idx ON transactions (policy_id);
CREATE UNIQUE INDEX IF NOT EXISTS transactions_intent_uq
  ON transactions (intent_id) WHERE intent_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS transactions_provider_payment_uq
  ON transactions (provider, provider_payment_id) WHERE provider_payment_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_intents (
  id                 uuid PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  plan_id            text NOT NULL REFERENCES plans(id),
  term               text NOT NULL CHECK (term IN ('Monthly', 'Annual')),
  addons             jsonb NOT NULL DEFAULT '[]'::jsonb,
  amount_cents       integer NOT NULL CHECK (amount_cents > 0),
  currency           text NOT NULL DEFAULT 'usd',
  provider           text NOT NULL,
  provider_intent_id text,
  client_secret      text,
  status             text NOT NULL DEFAULT 'requires_payment_method'
                       CHECK (status IN ('requires_payment_method', 'processing',
                                         'succeeded', 'failed', 'canceled')),
  idempotency_key    text,
  transaction_id     text,
  metadata           jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_intents_user_idx ON payment_intents (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payment_intents_provider_uq
  ON payment_intents (provider, provider_intent_id) WHERE provider_intent_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS payment_intents_idem_uq
  ON payment_intents (user_id, idempotency_key) WHERE idempotency_key IS NOT NULL;

CREATE TABLE IF NOT EXISTS payment_methods (
  id                 uuid PRIMARY KEY,
  user_id            uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider           text NOT NULL,
  provider_method_id text NOT NULL,
  brand              text NOT NULL,
  last4              text NOT NULL CHECK (char_length(last4) = 4),
  exp_month          integer NOT NULL CHECK (exp_month BETWEEN 1 AND 12),
  exp_year           integer NOT NULL CHECK (exp_year BETWEEN 2000 AND 2100),
  is_primary         boolean NOT NULL DEFAULT false,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS payment_methods_user_idx ON payment_methods (user_id, created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS payment_methods_provider_uq
  ON payment_methods (provider, provider_method_id);
CREATE UNIQUE INDEX IF NOT EXISTS payment_methods_primary_uq
  ON payment_methods (user_id) WHERE is_primary = true;

CREATE TABLE IF NOT EXISTS notifications (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title       text NOT NULL,
  body        text NOT NULL,
  type        text NOT NULL,
  icon        text NOT NULL DEFAULT 'bell',
  tone        text NOT NULL DEFAULT 'blue',
  read        boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS support_topics (
  id          text PRIMARY KEY,
  label       text NOT NULL,
  icon        text NOT NULL,
  tone        text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS faqs (
  id          text PRIMARY KEY,
  topic       text NOT NULL REFERENCES support_topics(id),
  question    text NOT NULL,
  answer      text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS support_tickets (
  id          uuid PRIMARY KEY,
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  subject     text NOT NULL,
  topic       text,
  status      text NOT NULL DEFAULT 'open'
                CHECK (status IN ('open', 'pending', 'closed')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_tickets_user_idx ON support_tickets (user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_status_idx ON support_tickets (status);

CREATE TABLE IF NOT EXISTS support_messages (
  id          uuid PRIMARY KEY,
  ticket_id   uuid NOT NULL REFERENCES support_tickets(id) ON DELETE CASCADE,
  sender_role text NOT NULL CHECK (sender_role IN ('customer', 'agent', 'system')),
  sender_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  sender_name text,
  body        text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx ON support_messages (ticket_id, created_at);

CREATE TABLE IF NOT EXISTS webhook_events (
  id           text PRIMARY KEY,
  provider     text NOT NULL,
  event_type   text NOT NULL,
  payload      jsonb NOT NULL,
  status       text NOT NULL DEFAULT 'received'
                 CHECK (status IN ('received', 'processed', 'failed')),
  error        text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  user_id         uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope           text NOT NULL,
  key             text NOT NULL,
  request_hash    text NOT NULL,
  response_status integer,
  response_body   jsonb,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, scope, key)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key          text PRIMARY KEY,
  window_start timestamptz NOT NULL,
  count        integer NOT NULL,
  expires_at   timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS rate_limits_expiry_idx ON rate_limits (expires_at);

CREATE TABLE IF NOT EXISTS audit_logs (
  id           uuid PRIMARY KEY,
  actor_id     uuid,
  actor_role   text,
  action       text NOT NULL,
  entity_type  text,
  entity_id    text,
  ip           text,
  user_agent   text,
  request_id   text,
  metadata     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_logs_created_idx ON audit_logs (created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_actor_idx ON audit_logs (actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_action_idx ON audit_logs (action, created_at DESC);
