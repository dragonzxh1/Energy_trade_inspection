-- Do not import the unscoped Stripe IDs in users. They may belong to a different business.
-- users.plan remains an independent administrative grant.
CREATE TABLE eti_billing_customers (
  account_id       text NOT NULL,
  livemode         boolean NOT NULL,
  user_id          text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  customer_id      text NOT NULL,
  attempt_id       text NOT NULL,
  checkout_id      text NOT NULL,
  checkout_plan    text NOT NULL CHECK (checkout_plan IN ('starter', 'professional')),
  subscription_id  text,
  status           text NOT NULL DEFAULT 'pending',
  paid_until       timestamptz,
  invoice_id       text,
  updated_at       timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, livemode, user_id),
  UNIQUE (account_id, livemode, customer_id),
  UNIQUE (account_id, livemode, checkout_id),
  UNIQUE (account_id, livemode, subscription_id),
  CHECK (paid_until IS NULL OR (invoice_id IS NOT NULL AND subscription_id IS NOT NULL))
);
CREATE INDEX eti_billing_user_idx ON eti_billing_customers(user_id);

-- Store only the deduplication key, never the full webhook payload or customer details.
CREATE TABLE eti_billing_events (
  account_id     text NOT NULL,
  livemode       boolean NOT NULL,
  event_id       text NOT NULL,
  event_type     text NOT NULL,
  processed_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (account_id, livemode, event_id)
);
