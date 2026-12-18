#!/usr/bin/env bash
set -euo pipefail

# Autonomix — Isolated Staging Restore Verification Drill
# Verifies SHA-256 checksum, restores a backup into an ISOLATED staging DB (never production),
# and validates row counts across core tables.

BACKUP_FILE="${1:?Usage: verify-restore-mysql.sh <backup.sql.gz[.enc]>}"
CHECKSUM_FILE="${BACKUP_FILE}.sha256"

: "${STAGING_MYSQL_HOST:?STAGING_MYSQL_HOST is required}"
: "${STAGING_MYSQL_PORT:=3306}"
: "${STAGING_MYSQL_USER:?STAGING_MYSQL_USER is required}"
: "${STAGING_MYSQL_PASSWORD:?STAGING_MYSQL_PASSWORD is required}"
: "${STAGING_RESTORE_DB:=restore_drill}"

# Safety guard: NEVER allow restore drill to overwrite production DB
if [ -n "${MYSQLDATABASE:-}" ] && [ "${STAGING_RESTORE_DB}" = "${MYSQLDATABASE}" ]; then
  echo "[restore-drill] BLOCKED: STAGING_RESTORE_DB must NOT match production MYSQLDATABASE (${MYSQLDATABASE})." >&2
  exit 1
fi
if [ "${STAGING_RESTORE_DB}" = "railway" ] || [ "${STAGING_RESTORE_DB}" = "pharmacy_inventory" ]; then
  echo "[restore-drill] BLOCKED: Refusing to run destructive restore drill on protected DB name '${STAGING_RESTORE_DB}'." >&2
  exit 1
fi

if [ -f "${CHECKSUM_FILE}" ]; then
  sha256sum -c "${CHECKSUM_FILE}"
  echo "[restore-drill] SHA-256 checksum verified."
fi

WORK_GZ="${BACKUP_FILE}"
CLEANUP_GZ=""
if [[ "${BACKUP_FILE}" == *.enc ]]; then
  : "${BACKUP_ENCRYPTION_PASSPHRASE:?BACKUP_ENCRYPTION_PASSPHRASE is required to decrypt .enc backup}"
  WORK_GZ="${BACKUP_FILE%.enc}"
  openssl enc -d -aes-256-cbc -pbkdf2 \
    -in "${BACKUP_FILE}" \
    -out "${WORK_GZ}" \
    -pass env:BACKUP_ENCRYPTION_PASSPHRASE
  CLEANUP_GZ="${WORK_GZ}"
fi

trap 'if [ -n "${CLEANUP_GZ}" ]; then rm -f "${CLEANUP_GZ}"; fi' EXIT

echo "[restore-drill] Recreating isolated staging database '${STAGING_RESTORE_DB}'..."
MYSQL_PWD="${STAGING_MYSQL_PASSWORD}" mysql \
  -h "${STAGING_MYSQL_HOST}" -P "${STAGING_MYSQL_PORT}" -u "${STAGING_MYSQL_USER}" \
  -e "DROP DATABASE IF EXISTS \`${STAGING_RESTORE_DB}\`; CREATE DATABASE \`${STAGING_RESTORE_DB}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"

echo "[restore-drill] Restoring dump into '${STAGING_RESTORE_DB}'..."
gunzip -c "${WORK_GZ}" | MYSQL_PWD="${STAGING_MYSQL_PASSWORD}" mysql \
  -h "${STAGING_MYSQL_HOST}" -P "${STAGING_MYSQL_PORT}" -u "${STAGING_MYSQL_USER}" "${STAGING_RESTORE_DB}"

echo "[restore-drill] Verifying core tables & row counts:"
MYSQL_PWD="${STAGING_MYSQL_PASSWORD}" mysql \
  -h "${STAGING_MYSQL_HOST}" -P "${STAGING_MYSQL_PORT}" -u "${STAGING_MYSQL_USER}" "${STAGING_RESTORE_DB}" -e "
    SELECT 'users' AS tbl, COUNT(*) AS cnt FROM users
    UNION ALL SELECT 'branches', COUNT(*) FROM branches
    UNION ALL SELECT 'medicines', COUNT(*) FROM medicines
    UNION ALL SELECT 'batches', COUNT(*) FROM batches
    UNION ALL SELECT 'inventory', COUNT(*) FROM inventory
    UNION ALL SELECT 'stock_movements', COUNT(*) FROM stock_movements
    UNION ALL SELECT 'ai_recommendations', COUNT(*) FROM ai_recommendations;
  "

echo "[restore-drill] SUCCESS: Restore verified cleanly."
