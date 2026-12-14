-- Register URLs cover many hulls. Keep a version history per IMO, separate from document leads.
CREATE TABLE case_register_versions (
  url text NOT NULL,
  record_key text NOT NULL CHECK (record_key ~ '^[1-9][0-9]{6}$'),
  fingerprint text NOT NULL CHECK (fingerprint ~ '^[a-f0-9]{64}$'),
  title text NOT NULL,
  source_date date NOT NULL,
  present boolean NOT NULL,
  first_seen timestamptz NOT NULL DEFAULT clock_timestamp(),
  last_seen timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (url, record_key, fingerprint)
);
CREATE INDEX case_register_latest ON case_register_versions(url, record_key, last_seen DESC);
CREATE TABLE case_search_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  feed text NOT NULL,
  finished_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ok boolean NOT NULL,
  seen integer NOT NULL DEFAULT 0,
  added integer NOT NULL DEFAULT 0,
  changed integer NOT NULL DEFAULT 0,
  missing integer NOT NULL DEFAULT 0,
  source_date date,
  error_message text,
  CHECK ((ok AND error_message IS NULL AND seen > 0) OR (NOT ok AND error_message IS NOT NULL))
);
CREATE INDEX case_search_latest ON case_search_runs(feed, id DESC);
