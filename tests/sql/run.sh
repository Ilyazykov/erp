#!/usr/bin/env bash
# Runs every tests/sql/*.test.sql, each in a database of its own (created and dropped here), from the repository's
# root -- a test \i's the migrations it checks by their path. Connection: the usual PG* variables (CI: the
# workflow's Postgres service). A test stops at its first failed check (check() raises).
# Run: PGHOST=localhost PGUSER=postgres bash tests/sql/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
failed=0
for t in tests/sql/*.test.sql; do
  db="t_$(basename "$t" .test.sql | tr -c 'a-z0-9\n' '_')"
  dropdb --if-exists "$db" >/dev/null 2>&1 || true
  createdb "$db"
  echo "== $t"
  if ! psql -X -q -v ON_ERROR_STOP=1 -o /dev/null -d "$db" -f tests/sql/check.sql -f "$t" 2>&1 | sed -e 's/^psql:[^ ]* NOTICE:  //' -e 's/^NOTICE:  //'; then failed=1; fi
  dropdb "$db"
done
exit $failed
