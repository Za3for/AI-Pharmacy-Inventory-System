# Autonomix — Production Operations Runbook

> **Audience:** Backend / DevOps / On-Call Engineers operating live pharmacy chains on Autonomix.
> **Deployment Topology:** Dedicated MySQL database per pharmacy chain (first 5–10 pilot/production customers). Demo/seed data MUST NEVER be connected to production databases (`ALLOW_DEMO_SEED` is hard-blocked when `NODE_ENV=production`).

---

## 1. Service Inventory & Health Check Endpoints

| Service | Host | Health Endpoint | Expected Response | Alert Threshold |
|---|---|---|---|---|
| **Backend API (Liveness)** | Railway (`ai-pharmacy-inventory-system-production.up.railway.app`) | `GET /api/health` | `200 OK` | 2 consecutive failures (60s interval) |
| **Backend API + MySQL (Readiness)** | Railway | `GET /api/health/db` | `200 OK` (`SELECT 1` succeeds) | 2 consecutive failures -> **P0 Page** |
| **Python AI Service** | Railway (`diligent-harmony-production.up.railway.app`) | `GET /health` | `200 OK` (`status: ok`) | 3 consecutive failures -> **P1 Alert** |
| **Frontend Web Dashboard** | Vercel (`ai-pharmacy-inventory-system-one.vercel.app`) | `GET /` | `200 OK` | 2 consecutive failures -> **P0 Page** |

### Uptime Monitoring Setup (UptimeRobot / BetterStack / Cronitor)
Configure 3 HTTP(S) monitors with **60-second check interval** and **10-second timeout**:
1. `https://<backend-host>/api/health/db` — assert HTTP `200`.
2. `https://<ai-host>/health` — assert HTTP `200`.
3. `https://<frontend-host>/` — assert HTTP `200`.

Route **P0** alerts (`/api/health/db`, frontend) to SMS/Phone/Telegram immediately; route **P1** alerts (AI `/health`) to Telegram/Email (core pharmacy POS/inventory operations continue running via graceful degradation even if AI is temporarily offline).

---

## 2. Automated Daily Backup & Monthly Restore Drill (Railway MySQL)

### 2.1 Daily Automated Backup (Scheduled 03:00 AM Cairo Time)
Run from a Railway Cron Job, GitHub Actions scheduled runner, or dedicated backup host using a **read-only backup user** (`SELECT, LOCK TABLES, SHOW VIEW, TRIGGER`):

```bash
#!/usr/bin/env bash
set -euo pipefail

TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
BACKUP_FILE="autonomix_${TENANT_SLUG}_${TIMESTAMP}.sql.gz"

# Consistent InnoDB snapshot without blocking POS writes
mysqldump \
  --host="${MYSQLHOST}" \
  --port="${MYSQLPORT}" \
  --user="${MYSQL_BACKUP_USER}" \
  --password="${MYSQL_BACKUP_PASSWORD}" \
  --single-transaction \
  --quick \
  --routines \
  --triggers \
  --set-gtid-purged=OFF \
  "${MYSQLDATABASE}" | gzip -9 > "${BACKUP_FILE}"

# Verify non-empty archive and generate checksum
test -s "${BACKUP_FILE}"
sha256sum "${BACKUP_FILE}" > "${BACKUP_FILE}.sha256"

# Upload to off-site encrypted object storage (Cloudflare R2 / AWS S3 / Backblaze B2)
aws s3 cp "${BACKUP_FILE}" "s3://${BACKUP_BUCKET}/${TENANT_SLUG}/daily/${BACKUP_FILE}" --sse AES256
aws s3 cp "${BACKUP_FILE}.sha256" "s3://${BACKUP_BUCKET}/${TENANT_SLUG}/daily/${BACKUP_FILE}.sha256" --sse AES256

rm -f "${BACKUP_FILE}" "${BACKUP_FILE}.sha256"
```

**Retention Policy:**
- Daily snapshots: retain **30 days**.
- Weekly snapshots (Sunday): retain **90 days**.
- Monthly snapshots (1st of month): retain **12 months**.

### 2.2 Mandatory Monthly Restore Drill
A backup that has never been restored is **not** a backup. On the 1st week of every month, restore the latest daily dump into an **isolated staging MySQL instance** (NEVER production):

```bash
# 1. Download & verify checksum
aws s3 cp "s3://${BACKUP_BUCKET}/${TENANT_SLUG}/daily/${LATEST_FILE}" .
aws s3 cp "s3://${BACKUP_BUCKET}/${TENANT_SLUG}/daily/${LATEST_FILE}.sha256" .
sha256sum -c "${LATEST_FILE}.sha256"

# 2. Restore into staging DB
mysql -h "${STAGING_HOST}" -P "${STAGING_PORT}" -u "${STAGING_USER}" -p"${STAGING_PASS}" \
  -e "DROP DATABASE IF EXISTS restore_drill; CREATE DATABASE restore_drill CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
gunzip -c "${LATEST_FILE}" | mysql -h "${STAGING_HOST}" -P "${STAGING_PORT}" -u "${STAGING_USER}" -p"${STAGING_PASS}" restore_drill

# 3. Verify critical tables & row counts
mysql -h "${STAGING_HOST}" -P "${STAGING_PORT}" -u "${STAGING_USER}" -p"${STAGING_PASS}" restore_drill -e "
  SELECT 'users' AS tbl, COUNT(*) AS cnt FROM users
  UNION ALL SELECT 'branches', COUNT(*) FROM branches
  UNION ALL SELECT 'medicines', COUNT(*) FROM medicines
  UNION ALL SELECT 'batches', COUNT(*) FROM batches
  UNION ALL SELECT 'inventory', COUNT(*) FROM inventory
  UNION ALL SELECT 'stock_movements', COUNT(*) FROM stock_movements
  UNION ALL SELECT 'ai_recommendations', COUNT(*) FROM ai_recommendations
  UNION ALL SELECT 'import_history', COUNT(*) FROM import_history;
"
```

Record the drill date, dump size, restore duration (RTO), and row counts in the operations log. Target **RPO <= 24h**, **RTO <= 30 minutes**.

---

## 3. Incident Response Playbooks

### Playbook A — MySQL Database Down / `/api/health/db` Returns `503`
1. **Confirm scope:** Check Railway MySQL service status & metrics (CPU, RAM, disk space, active connections).
2. **Inspect Backend logs** on Railway for `ER_CON_COUNT_ERROR`, `ETIMEDOUT`, or `ECONNREFUSED`.
3. **Mitigate:**
   - If connection pool exhausted: restart Backend replica on Railway to reset idle connections; verify `DB_CONNECTION_LIMIT` fits MySQL `max_connections`.
   - If disk full: expand Railway MySQL volume immediately and inspect `audit_logs` / `stock_movements` growth.
   - If corrupted/unrecoverable: execute Restore Procedure (Section 2.2) into a fresh MySQL instance and update `MYSQLHOST`/`DATABASE_URL` env vars on Backend & AI services.
4. **Verify recovery:** `curl -i https://<backend-host>/api/health/db` returns `200 OK`, then verify POS & Inventory pages load cleanly.

### Playbook B — Python AI Service Down or Gemini `429`/`503` Spikes
1. **Impact check:** Core pharmacy operations (POS sales, stock movements, transfers, purchases, Excel import) do **NOT** depend on the Python AI service and must remain 100% operational.
2. **Check AI logs** on Railway (`diligent-harmony`) for:
   - `503 UNAVAILABLE` / `429 RESOURCE_EXHAUSTED` from Gemini API -> confirm deterministic router fallback is handling Arabic/English chatbot queries automatically.
   - `OOMKilled` / high RSS -> restart replica and check `AI_MAX_CONCURRENCY` (keep <= 4 on small Railway plans).
   - `ER_ACCESS_DENIED_ERROR` -> verify `ai_agents_ro` read-only DB user credentials.
3. **Verify recovery:** `curl -i https://<ai-host>/health` returns `200 OK`.

### Playbook C — Credential Leak / Emergency Secret Rotation
If any secret (`JWT_SECRET`, `ETA_ENCRYPTION_KEY`, `AI_INTERNAL_TOKEN`, `GEMINI_API_KEY`, or DB passwords) is exposed:
1. **Immediately rotate secrets** in Railway Environment Variables (Backend + AI Service):
   - Generate new 64-char hex `JWT_SECRET`: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
   - Generate new 64-char hex `AI_INTERNAL_TOKEN` (must match in both Backend and AI Service).
   - Rotate `GEMINI_API_KEY` in Google AI Studio and update Railway AI Service.
   - Rotate MySQL passwords for `pharmacy_app` and `ai_agents_ro` via `ALTER USER ... IDENTIFIED BY '...'`.
   - **Note on `ETA_ENCRYPTION_KEY`:** If ETA credentials are stored encrypted in `branch_eta_credentials`, re-encrypt or re-enter branch ETA credentials after rotating `ETA_ENCRYPTION_KEY`.
2. **Force-revoke all active user sessions immediately** (without waiting for JWT expiry):
   ```sql
   UPDATE users SET token_version = token_version + 1;
   ```
   *(Server-side `auth.middleware.js` rejects all previously issued JWTs with `401` immediately.)*
3. **Redeploy** Backend and AI services on Railway.
4. **Audit:** Inspect `audit_logs` for unauthorized actions during the exposure window.
