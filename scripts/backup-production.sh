#!/usr/bin/env sh
set -eu

COMPOSE_FILE="${COMPOSE_FILE:-docker-compose.prod.yml}"
BACKUP_DIR="${BACKUP_DIR:-./backups}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p "$BACKUP_DIR"

docker exec geodurak_db_prod \
  pg_dump -U "${POSTGRES_USER:-geodurak_bootstrap}" -d "${DB_NAME:-geodurak_db}" -Fc \
  > "${BACKUP_DIR}/geodurak-${TIMESTAMP}.dump"

chmod 600 "${BACKUP_DIR}/geodurak-${TIMESTAMP}.dump"
echo "Created ${BACKUP_DIR}/geodurak-${TIMESTAMP}.dump"
