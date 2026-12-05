# Unresolved Issues & Limitations

- **Verification Timestamp:** 2026-12-05T22:18:04+02:00

## 1. Infrastructure Blockers (Required Before Production)
- **[CRITICAL] No MySQL Read Replica (`TEST_6_DATABASE_REPLICATION` — BLOCKED):**
  - `SHOW REPLICA STATUS` returned 0 rows. Live replication lag, disconnect recovery, and stale-read handling could not be executed.
- **[CRITICAL] No Standby Database or Automatic Failover (`TEST_7_FAILOVER_AND_RECOVERY` — BLOCKED):**
  - Only graceful `503` error handling is verified when Primary DB is unavailable. Automatic Standby promotion and recovery time (`RTO`/`RPO`) are unverified.
- **[CRITICAL] No Encrypted Cloud Backup & Automated Restore Pipeline (`TEST_8_BACKUP_AND_RESTORE` — BLOCKED):**
  - Local `mysqldump.exe` schema dump passed, but Cloud Backup Storage (S3/GCS/Azure), backup encryption, retention policies, and point-in-time restore into an isolated staging DB are not configured.

## 2. Medium / Low Operational Items
- **[MEDIUM] Authenticated Browser E2E Verification of Simulation Center UI:**
  - The browser subagent verified `http://127.0.0.1:5173/login` loads with 0 console errors, but stopped at the login screen (`AUTH_REQUIRED`) because credentials were not injected. Authenticated visual inspection of the `Simulation Center` tab after login remains to be confirmed interactively by the Admin.
- **[LOW] `AI/run_chatbot_service.py` Standalone Env:**
  - Relies on `connect_from_env()` (`os.environ["DB_USER"]`). Keep running under `AI/.env` (`ai_agents_ro`) and never pass `pharmacy_app` credentials to it.
- **[INFORMATIONAL] `AI/tests/test_golden_end_to_end.py`:**
  - Existing suite reports `75 passed, 1 xfailed` (1 expected xfail by design).
