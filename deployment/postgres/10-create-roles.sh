#!/bin/sh
set -eu

for secret in "$POSTGRES_PASSWORD" "$DB_PASS" "$DB_MIGRATION_PASS"; do
  distinct=$(printf '%s' "$secret" | fold -w 1 | sort -u | wc -l)
  if [ "${#secret}" -lt 24 ] || [ "$distinct" -lt 12 ]; then
    echo "PostgreSQL role passwords must be strong, unique secrets of at least 24 characters." >&2
    exit 1
  fi
  normalized=$(printf '%s' "$secret" | tr '[:upper:]' '[:lower:]')
  case "$normalized" in
    *replace_with_*|your_*|*example*|password|changeme|durak123)
      echo "PostgreSQL role passwords must be replaced with unique secrets." >&2
      exit 1
      ;;
  esac
done

if [ "$DB_USER" != "geodurak_app" ] || [ "$DB_MIGRATION_USER" != "geodurak_migrator" ] \
  || [ "$POSTGRES_USER" = "$DB_USER" ] || [ "$POSTGRES_USER" = "$DB_MIGRATION_USER" ]; then
  echo "Use distinct bootstrap, geodurak_app, and geodurak_migrator PostgreSQL roles." >&2
  exit 1
fi

psql \
  --username "$POSTGRES_USER" \
  --dbname "$POSTGRES_DB" \
  --set ON_ERROR_STOP=1 \
  --set app_user="$DB_USER" \
  --set app_password="$DB_PASS" \
  --set migration_user="$DB_MIGRATION_USER" \
  --set migration_password="$DB_MIGRATION_PASS" \
  --set database_name="$POSTGRES_DB" <<'SQL'
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'app_user', :'app_password') \gexec
SELECT format('CREATE ROLE %I LOGIN PASSWORD %L', :'migration_user', :'migration_password') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'database_name', :'app_user') \gexec
SELECT format('GRANT CONNECT ON DATABASE %I TO %I', :'database_name', :'migration_user') \gexec
ALTER SCHEMA public OWNER TO :"migration_user";
GRANT USAGE ON SCHEMA public TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"migration_user" IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO :"app_user";
ALTER DEFAULT PRIVILEGES FOR ROLE :"migration_user" IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO :"app_user";
SQL
