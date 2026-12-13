-- Leads are observations, never public cases. Keep metadata only.
CREATE TABLE case_leads (
  url text NOT NULL,
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  title text NOT NULL,
  source_date date NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT now(),
  last_seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (url, fingerprint)
);

-- Multiple documents can support a single editorial event, and vice versa.
CREATE TABLE case_events (
  event_key text PRIMARY KEY,
  slug text UNIQUE NOT NULL,
  page_id uuid UNIQUE REFERENCES seo_content(id)
);
CREATE TABLE case_revisions (
  event_key text NOT NULL REFERENCES case_events(event_key),
  digest text NOT NULL CHECK (digest ~ '^[a-f0-9]{64}$'),
  payload jsonb NOT NULL,
  state text NOT NULL DEFAULT 'pending'
    CHECK (state IN ('pending','superseded','published','rejected','withdrawn')),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_at timestamptz,
  reviewer text,
  decision_note text,
  withdrawn_at timestamptz,
  withdrawn_by text,
  withdrawal_note text,
  PRIMARY KEY (event_key, digest)
);
CREATE UNIQUE INDEX case_one_active_revision ON case_revisions(event_key, state)
  WHERE state IN ('pending','published');
