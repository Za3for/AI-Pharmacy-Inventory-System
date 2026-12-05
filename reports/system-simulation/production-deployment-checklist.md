# Production Deployment Checklist

- **Target Verdict:** **READY FOR INFRASTRUCTURE SETUP** (Complete all items below before production traffic)

## Phase 1 — Database High Availability & Backups (Required)
- [ ] Provision **Managed MySQL Primary** (e.g., AWS RDS / Cloud SQL) with `log_bin=ON` and `binlog_format=ROW`.
- [ ] Provision **MySQL Read Replica** and set `DB_READ_HOST` / `DB_READ_PORT` in `backend/.env` and `DB_HOST` in `AI/.env` (pointing AI to the Read Replica with `ai_agents_ro`).
- [ ] Provision **Standby Database** with automatic failover (`Multi-AZ` / `HA`) and run a timed failover drill (`TEST_7`).
- [ ] Enable **Encrypted Automated Daily Backups + Point-in-Time Recovery (Binlog Archiving)** to Cloud Storage with 14–30 day retention.
- [ ] Execute a **Full Backup & Restore Drill** into an isolated temporary database and verify row counts (`TEST_8`).

## Phase 2 — Security & Secrets Hardening
- [ ] Rotate all `.env` secrets (`JWT_SECRET`, `ADMIN_SETUP_SECRET`, `DB_PASSWORD`, `AI_AGENT_API_KEY`) for production.
- [ ] Verify `ai_agents_ro` has strictly `SELECT` privileges on the production/replica database (`TEST_5`).
- [ ] Configure strict `CORS_ORIGIN` (production domain only) and HTTPS/TLS termination.

## Phase 3 — Final Pre-Launch Sign-Off
- [ ] Sign in to the Admin Dashboard and run a final **System Simulation Center** check (`SIM-*`) after infrastructure is attached so Tests 6, 7, and 8 transition from `BLOCKED` to `PASSED`.
- [ ] Confirm all 12 scenarios pass with `0` failed and `0` blocked before opening to branch staff.
