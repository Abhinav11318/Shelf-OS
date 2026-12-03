#!/usr/bin/env bash
# Encrypted logical backup of the ShelfOS schema (PRD §9.3: Supabase Free has no automatic
# backups). Run on the operator's schedule and BEFORE every migration.
#
#   MIGRATION_DATABASE_URL=postgres://... BACKUP_PASSPHRASE=... ./scripts/backup.sh [out-dir]
#   ./scripts/backup.sh --restore <file.dump.enc> <NON_PROD_DATABASE_URL>
#
# Restore is only allowed into a non-production database you name explicitly.
set -euo pipefail

: "${BACKUP_PASSPHRASE:?Set BACKUP_PASSPHRASE (store it in a password manager, never in the repo)}"

if [[ "${1:-}" == "--restore" ]]; then
  file="${2:?backup file required}"
  target="${3:?target non-production DATABASE_URL required}"
  if [[ "${target}" == "${MIGRATION_DATABASE_URL:-}" || "${target}" == "${DATABASE_URL:-}" ]]; then
    echo "Refusing to restore over the configured source database." >&2
    exit 3
  fi
  openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "${file}" \
    | pg_restore --no-owner --no-privileges --schema=shelfos --dbname="${target}"
  echo "restored ${file} into target database"
  exit 0
fi

: "${MIGRATION_DATABASE_URL:?Set MIGRATION_DATABASE_URL}"
out="${1:-./backups}"
mkdir -p "${out}"
chmod 700 "${out}"
stamp="$(date -u +%Y%m%dT%H%M%SZ)"
file="${out}/shelfos-${stamp}.dump.enc"

pg_dump --format=custom --no-owner --schema=shelfos --schema=shelfos_meta "${MIGRATION_DATABASE_URL}" \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 200000 -salt -pass env:BACKUP_PASSPHRASE -out "${file}"
chmod 600 "${file}"
echo "wrote ${file}"
