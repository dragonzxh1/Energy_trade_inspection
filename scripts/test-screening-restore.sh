#!/usr/bin/env bash
# Restore a local acceptance database into a separate, empty acceptance database.
# Usage: PGHOST=127.0.0.1 PGPORT=... PGUSER=... bash scripts/test-screening-restore.sh SOURCE TARGET EVIDENCE_DIR
set -euo pipefail
[[ $# == 3 ]] || { echo 'Expected source database, target database and a new evidence directory' >&2; exit 2; }
source_db=$1
target_db=$2
evidence=$3
[[ ${PGHOST:-} == 127.0.0.1 || ${PGHOST:-} == localhost ]] || { echo 'A loopback PGHOST is required' >&2; exit 2; }
[[ -z ${PGHOSTADDR:-} && -z ${PGSERVICE:-} ]] || { echo 'Use the explicit loopback connection' >&2; exit 2; }
[[ "$source_db" =~ ^eti_acceptance[a-zA-Z0-9_]*$ && "$target_db" =~ ^eti_acceptance[a-zA-Z0-9_]*$ && "$source_db" != "$target_db" ]] || { echo 'Use two distinct acceptance databases' >&2; exit 2; }
# A manually created target may contain other schemas even if public is empty.
objects=$(psql -XAtq --set=ON_ERROR_STOP=1 -d "$target_db" -c "SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname NOT IN ('pg_catalog','information_schema') AND n.nspname NOT LIKE 'pg_toast%' AND c.relkind IN ('r','p','v','m','S','f')")
[[ "$objects" == 0 ]] || { echo 'Target already contains database objects' >&2; exit 2; }
umask 077
mkdir "$evidence"
pg_dump -Fc --file="$evidence/database.dump" "$source_db"
(cd "$evidence" && sha256sum database.dump > SHA256SUMS && sha256sum -c SHA256SUMS)
pg_restore --exit-on-error --single-transaction --no-owner --no-privileges --dbname="$target_db" "$evidence/database.dump"

summarize() {
  psql -XAtq --set=ON_ERROR_STOP=1 -d "$1" <<'SQL'
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SELECT 'server_version=' || current_setting('server_version');
SELECT 'migrations=' || count(*) || '/' || md5(string_agg(filename, ',' ORDER BY filename)) FROM schema_migrations;
SELECT 'entities=' || count(*) FROM entities;
SELECT 'users=' || count(*) FROM users;
SELECT 'entries=' || count(*) || '/' || md5(coalesce(string_agg(md5(to_jsonb(e)::text), '' ORDER BY id),'')) FROM sanctions_entries e;
SELECT 'active=' || coalesce((SELECT jsonb_build_array(version, source_exported_at, synced_at, source_checks)::text FROM sanctions_sync_log WHERE source='opensanctions' AND status='success' AND source_exported_at IS NOT NULL ORDER BY synced_at DESC LIMIT 1),'missing');
SELECT 'trades=' || count(*) || '/' || md5(coalesce(string_agg(md5(result_json::text), '' ORDER BY id),'')) FROM trade_sessions;
SELECT 'watches=' || count(*) || '/' || md5(coalesce(string_agg(md5(to_jsonb(w)::text), '' ORDER BY id),'')) FROM watched_trades w;
SELECT 'alerts=' || count(*) FROM watched_trade_alerts;
COMMIT;
SQL
}
summarize "$source_db" > "$evidence/before.txt"
summarize "$target_db" > "$evidence/after.txt"
for label in migrations entries trades watches; do
  grep -Eq "^${label}=[1-9][0-9]*/" "$evidence/before.txt" || { echo "Missing fixture for $label" >&2; exit 1; }
done
if grep -qx 'active=missing' "$evidence/before.txt"; then echo 'No active sanctions snapshot' >&2; exit 1; fi
diff -u "$evidence/before.txt" "$evidence/after.txt"
echo 'Core data, accepted snapshot, migration ledger and saved screening results match after restore.'
