# Blocked & Not Implemented Features

## Blocked by Local Infrastructure (3 Scenarios)
1. **MySQL Read Replica (`TEST_6_DATABASE_REPLICATION` — `BLOCKED`):** No physical/containerized MySQL Read Replica instance is provisioned locally (`SHOW REPLICA STATUS` returned 0 rows). Backend `DB_READ_HOST` fallback (`pool.readPool`) is implemented and ready.
2. **Standby Database & Automated Failover (`TEST_7_FAILOVER_AND_RECOVERY` — `BLOCKED`):** No Standby DB or failover orchestrator exists locally. Backend graceful `503` outage handling is verified.
3. **Encrypted Cloud Backup & Automated Restore (`TEST_8_BACKUP_AND_RESTORE` — `BLOCKED`):** Local `mysqldump.exe` schema check works, but Cloud Backup Storage (S3/GCS/Azure), backup encryption, retention policies, and automated restore drills into a staging DB are not implemented/configured.

## Not Tested in Browser
- **Authenticated UI Click-Through (`NOT TESTED` in automated browser):** The browser subagent verified `/login` renders with 0 console errors but stopped at `AUTH_REQUIRED` without guessing credentials. All role endpoints and frontend production builds were verified via live HTTP + `npm run build`.
