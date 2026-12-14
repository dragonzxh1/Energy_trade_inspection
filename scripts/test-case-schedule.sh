#!/usr/bin/env bash
# Run under Bash. Shadow crontab in this shell and any child process. No real jobs are installed.
set -euo pipefail
export ETI_CRON_ALLOW_UNMANAGED_RUNNER=1 ETI_CRON_RUNNER=/bin/bash
export FIXTURE=""
crontab() {
  if [ "$1" = "-l" ]; then
    if [ "$FIXTURE" = BROKEN ]; then echo "permission denied" >&2; return 1; fi
    if [ -z "$FIXTURE" ]; then echo "no crontab for local" >&2; return 1; fi
    printf "%s\n" "$FIXTURE"
  elif [ "$1" = "-" ]; then
    printf "WRITE\n"
    cat
  else
    return 1
  fi
}
# Source the installer in a subshell so the harmless stub also applies on Git Bash.
run() { ( source scripts/setup-crontab.sh --case-search-only ); }
job='45 3 * * * /bin/bash case-search # ETI_TASK:case-search'
output=$(run)
test "$output" = "$(printf 'WRITE\n%s\nUpdated case search only.' "$job")"
fixture_head=$(printf '7 4 * * * /bin/true\n# BEGIN ETI MANAGED TASKS\nCRON_TZ=Asia/Singapore\n5 1 * * * /opt/existing # ETI_TASK:cleanup')
fixture_end=$(printf '# END ETI MANAGED TASKS\n# paused service')
FIXTURE=$(printf '%s\n%s' "$fixture_head" "$fixture_end")
expected=$(printf '%s\n%s\n%s' "$fixture_head" "$job" "$fixture_end")
output=$(run)
test "$output" = "$(printf 'WRITE\n%s\nUpdated case search only.' "$expected")"
FIXTURE="$expected"
test "$(run)" = 'Case search schedule already up to date.'
FIXTURE=$(printf '%s\n%s\n%s' "$expected" "$job" "$job")
test "$(run)" = "$output"
FIXTURE=BROKEN
if failed=$(run 2>&1); then exit 1; fi
[[ "$failed" != *WRITE* ]]
echo 'PASS isolated case-search cron insert, repeat, duplicate cleanup and read failure'
