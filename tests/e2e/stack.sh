#!/usr/bin/env bash
# Sobe um "mini Supabase" local para E2E: Postgres + GoTrue (auth) + PostgREST.
# Requer binários em $E2E_BIN/{gotrue/auth,pgrst/postgrest} (veja README).
# Uso: tests/e2e/stack.sh up | down
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
BIN="${E2E_BIN:?defina E2E_BIN com a pasta dos binários}"
DB=briques_e2e
PG="postgres://postgres:postgres@localhost:5432"
SECRET="e2e-local-jwt-secret-with-at-least-32-chars"
LOGS="${E2E_LOGS:-/tmp/briques-e2e}"
mkdir -p "$LOGS"

down() {
  pkill -f "$BIN/gotrue/auth" 2>/dev/null || true
  pkill -x auth 2>/dev/null || true  # o GoTrue roda como ./auth (cd na pasta)
  pkill -f "$BIN/pgrst/postgrest" 2>/dev/null || true
}

up() {
  down
  psql "$PG/postgres" -q -c "drop database if exists $DB with (force)" -c "create database $DB"
  psql "$PG/$DB" -q -v ON_ERROR_STOP=1 <<SQL
do \$\$ begin
  if not exists (select 1 from pg_roles where rolname='anon') then create role anon nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated nologin noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role nologin noinherit bypassrls; end if;
  if not exists (select 1 from pg_roles where rolname='authenticator') then create role authenticator login password 'authenticator' noinherit; end if;
  if not exists (select 1 from pg_roles where rolname='supabase_auth_admin') then create role supabase_auth_admin login password 'auth' createrole; end if;
end \$\$;
grant anon, authenticated, service_role to authenticator;
create schema auth authorization supabase_auth_admin;
grant create on database $DB to supabase_auth_admin;
alter role supabase_auth_admin set search_path = auth;
SQL

  export GOTRUE_DB_DRIVER=postgres
  export DATABASE_URL="postgres://supabase_auth_admin:auth@localhost:5432/$DB?search_path=auth"
  export GOTRUE_API_HOST=127.0.0.1 PORT=9999 API_EXTERNAL_URL=http://localhost:9999 GOTRUE_SITE_URL=http://localhost:5173
  export GOTRUE_JWT_SECRET="$SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated
  export GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_DISABLE_SIGNUP=false
  export GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 GOTRUE_LOG_LEVEL=warn
  (cd "$BIN/gotrue" && ./auth migrate) > "$LOGS/gotrue-migrate.log" 2>&1
  psql "$PG/$DB" -q -v ON_ERROR_STOP=1 <<SQL
grant usage on schema auth to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;
alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
alter default privileges in schema public grant all on functions to anon, authenticated, service_role;
alter default privileges in schema public grant all on sequences to anon, authenticated, service_role;
SQL
  for f in "$ROOT"/supabase/migrations/*.sql; do psql "$PG/$DB" -q -v ON_ERROR_STOP=1 -f "$f"; done

  (cd "$BIN/gotrue" && nohup ./auth serve > "$LOGS/gotrue.log" 2>&1 &)
  PGRST_DB_URI="postgres://authenticator:authenticator@localhost:5432/$DB" \
  PGRST_DB_SCHEMAS=public PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SECRET" PGRST_SERVER_PORT=3000 \
    nohup "$BIN/pgrst/postgrest" > "$LOGS/postgrest.log" 2>&1 &
  for i in $(seq 1 30); do
    if curl -sf localhost:9999/health >/dev/null && curl -sf localhost:3000/ >/dev/null; then echo "stack up"; return 0; fi
    sleep 0.5
  done
  echo "falha ao subir stack; veja $LOGS"; exit 1
}

"${1:-up}"
