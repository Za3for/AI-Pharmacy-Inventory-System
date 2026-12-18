#!/usr/bin/env bash
set -euo pipefail

# Autonomix — Automated MySQL Daily Backup Script (Linux / Railway / GitHub Actions)
# Required env vars: MYSQLHOST, MYSQLPORT, MYSQL_BACKUP_USER, MYSQL_BACKUP_PASSWORD, MYSQLDATABASE
# Optional env vars: TENANT_SLUG, BACKUP_OUT_DIR, BACKUP_ENCRYPTION_PASSPHRASE, BACKUP_STORAGE_BUCKET, AWS_ENDPOINT_URL

: "${MYSQLHOST:?MYSQLHOST is required}"
: "${MYSQLPORT:=3306}"
: "${MYSQL_BACKUP_USER:?MYSQL_BACKUP_USER is required}"
: "${MYSQL_BACKUP_PASSWORD:?MYSQL_BACKUP_PASSWORD is required}"
: "${MYSQLDATABASE:?MYSQLDATABASE is required}"

TENANT_SLUG="${TENANT_SLUG:-default}"
BACKUP_OUT_DIR="${BACKUP_OUT_DIR:-/tmp/autonomix-backups}"
TIMESTAMP="$(date -u +"%Y%m%dT%H%M%SZ")"
BASE_NAME="autonomix_${TENANT_SLUG}_${TIMESTAMP}.sql.gz"
mkdir -p "${BACKUP_OUT_DIR}"
RAW_FILE="${BACKUP_OUT_DIR}/${BASE_NAME}"
FINAL_FILE="${RAW_FILE}"

echo "[backup] Starting consistent InnoDB dump for ${MYSQLDATABASE}@${MYSQLHOST}:${MYSQLPORT}..."

MYSQL_PWD="${MYSQL_BACKUP_PASSWORD}" mysqldump \
  --host="${MYSQLHOST}" \
  --port="${MYSQLPORT}" \
  --user="${MYSQL_BACKUP_USER}" \
  --single-transaction \
  --quick \
  --routines \
  --triggers \
  --no-tablespaces \
  --set-gtid-purged=OFF \
  "${MYSQLDATABASE}" | gzip -9 > "${RAW_FILE}"

test -s "${RAW_FILE}"

if [ -n "${BACKUP_ENCRYPTION_PASSPHRASE:-}" ]; then
  ENC_FILE="${RAW_FILE}.enc"
  openssl enc -aes-256-cbc -pbkdf2 -salt \
    -in "${RAW_FILE}" \
    -out "${ENC_FILE}" \
    -pass env:BACKUP_ENCRYPTION_PASSPHRASE
  rm -f "${RAW_FILE}"
  FINAL_FILE="${ENC_FILE}"
  echo "[backup] Encrypted backup archive with AES-256-CBC (PBKDF2)."
fi

CHECKSUM_FILE="${FINAL_FILE}.sha256"
sha256sum "${FINAL_FILE}" > "${CHECKSUM_FILE}"
SIZE_BYTES="$(wc -c < "${FINAL_FILE}")"
echo "[backup] Created ${FINAL_FILE} (${SIZE_BYTES} bytes) + SHA-256 checksum."

if [ -n "${BACKUP_STORAGE_BUCKET:-}" ]; then
  AWS_ARGS=()
  if [ -n "${AWS_ENDPOINT_URL:-}" ]; then
    AWS_ARGS+=(--endpoint-url "${AWS_ENDPOINT_URL}")
  fi
  REMOTE_PREFIX="s3://${BACKUP_STORAGE_BUCKET}/${TENANT_SLUG}/daily"
  aws "${AWS_ARGS[@]}" s3 cp "${FINAL_FILE}" "${REMOTE_PREFIX}/$(basename "${FINAL_FILE}")" --sse AES256
  aws "${AWS_ARGS[@]}" s3 cp "${CHECKSUM_FILE}" "${REMOTE_PREFIX}/$(basename "${CHECKSUM_FILE}")" --sse AES256
  echo "[backup] Uploaded to ${REMOTE_PREFIX}/"
fi

echo "BACKUP_FILE=${FINAL_FILE}"
echo "CHECKSUM_FILE=${CHECKSUM_FILE}"
