-- Reviewer output is evidence for one exact revision. Neither table can publish a page.
CREATE TABLE case_semantic_checks (
  event_key text NOT NULL,
  digest text NOT NULL,
  input_hash text NOT NULL CHECK (input_hash ~ '^[a-f0-9]{64}$'),
  model text NOT NULL,
  checks jsonb NOT NULL CHECK (jsonb_typeof(checks) = 'array' AND jsonb_array_length(checks) > 0),
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (event_key,digest,input_hash),
  FOREIGN KEY (event_key,digest) REFERENCES case_revisions(event_key,digest)
);

CREATE TABLE case_auto_reviews (
  event_key text NOT NULL,
  digest text NOT NULL,
  policy text NOT NULL,
  context_hash text NOT NULL CHECK (context_hash ~ '^[a-f0-9]{64}$'),
  result text NOT NULL CHECK (result IN ('passed','hold','incomplete')),
  reasons text[] NOT NULL,
  release_blocks text[] NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (event_key,digest,policy,context_hash),
  FOREIGN KEY (event_key,digest) REFERENCES case_revisions(event_key,digest),
  CHECK ((result='passed') = (cardinality(reasons)=0))
);
CREATE INDEX case_auto_reviews_recent ON case_auto_reviews(event_key,digest,checked_at DESC);
