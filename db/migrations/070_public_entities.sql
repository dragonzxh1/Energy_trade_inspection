-- Exclude only the fixtures from 002, 009 and the demo terminal import.
ALTER TABLE entities ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
UPDATE entities SET is_demo = true
WHERE id IN ('demo-001', 'demo-terminal-fujairah-001')
   OR id ~ '^co-0(0[2-9]|1[0-3])$'
   OR id ~ '^vessel-00[1-9]$';

CREATE VIEW public_entities AS SELECT * FROM entities WHERE NOT is_demo;
