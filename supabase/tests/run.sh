#!/usr/bin/env bash
# Uji migrasi di PostgreSQL lokal sementara. Tidak menyentuh Supabase mana pun.
# Pakai: bash supabase/tests/run.sh   (opsional: PGBIN=/path/bin PGTEST_PORT=54399)
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
port="${PGTEST_PORT:-54399}"
dir="$(mktemp -d /tmp/sevnlife-pg.XXXXXX)"
# PostgreSQL menolak jalan sebagai root; pinjam pengguna postgres bila perlu.
as() { if [ "$(id -u)" = 0 ]; then su postgres -s /bin/bash -c "$1"; else bash -c "$1"; fi; }
[ "$(id -u)" = 0 ] && chown postgres "$dir"
cleanup() {
  as "'$PGBIN/pg_ctl' -D '$dir/data' -m immediate stop" >/dev/null 2>&1 || true
  rm -rf "$dir"
}
trap cleanup EXIT

as "'$PGBIN/initdb' -D '$dir/data' -U supabase_admin -A trust -E UTF8 --locale=C" >/dev/null
as "'$PGBIN/pg_ctl' -D '$dir/data' -w -l '$dir/log' -o \"-p $port -c listen_addresses='' -c unix_socket_directories='$dir'\" start" >/dev/null || { cat "$dir/log"; exit 1; }

psql_as() { local u="$1"; shift; "$PGBIN/psql" -X -q -v ON_ERROR_STOP=1 -h "$dir" -p "$port" -U "$u" -d postgres "$@"; }
psql_as supabase_admin -f "$here/shim.sql"
for round in pertama kedua; do
  for f in "$here"/../migrations/*.sql; do PGOPTIONS='-c client_min_messages=warning' psql_as postgres -1 -f "$f"; done
  echo "ok: migrasi jalan $round"
done

psql_as supabase_admin -At -c "
  select json_agg(json_build_object('tbl', n.nspname || '.' || c.relname, 'col', a.attname,
    'type', format_type(a.atttypid, null), 'nullable', not a.attnotnull,
    'check', (select string_agg(pg_get_constraintdef(k.oid), ' ') from pg_constraint k where k.conrelid = c.oid and k.contype = 'c' and k.conkey = array[a.attnum])))
  from pg_class c join pg_namespace n on n.oid = c.relnamespace join pg_attribute a on a.attrelid = c.oid
  where c.relkind = 'r' and a.attnum > 0 and not a.attisdropped
    and n.nspname in ('core','planning','journal','learning','tracking','finance','health','analytics','integration')" \
  | node "$here/check-columns.mjs"

if ! psql_as supabase_admin -o /dev/null -f "$here/behavior.sql" 2>"$dir/out"; then
  grep -vE 'NOTICE:|^CONTEXT|^PL/pgSQL|^SQL ' "$dir/out" || true; grep -E 'GAGAL|ERROR' "$dir/out" | head -5; exit 1
fi
[ "${VERBOSE:-}" ] && sed -n 's/.*NOTICE:  //p' "$dir/out"
echo "ok: $(grep -c 'NOTICE:  ok:' "$dir/out") pemeriksaan perilaku lulus"
