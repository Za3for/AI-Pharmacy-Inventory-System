# Service Health Report

- **Verification Timestamp:** 2026-12-05T22:18:04+02:00

| Service | Endpoint / Check | Observed Status | Details |
|---|---|---|---|
| **MySQL Primary Database** | `GET http://127.0.0.1:5000/api/health/db` | **HEALTHY** | `{"success":true,"message":"Database connection is healthy","database":"connected"}` (MySQL `9.7.4`, `log_bin=ON`, `ROW`) |
| **Node.js Backend** | `GET http://127.0.0.1:5000/api/health` | **HEALTHY** | `{"success":true,"message":"Backend is running"}` |
| **AI Chatbot Service** | `GET http://127.0.0.1:8001/health` | **HEALTHY** | `{"status": "ok"}` |
| **3 AI Agents (CLI Pipeline)** | `AI/run_simulation_cli.py` & `AI/run_audit_cli.py` | **HEALTHY** | Executed 5-branch / 30-med / 100-batch simulation cleanly (`Tests 1-5 PASSED`) |
| **React Frontend (Vite)** | `GET http://127.0.0.1:5173/` + Browser | **HEALTHY** | HTTP `200`, production build `dist/` succeeded (`656ms`), `/login` rendered with 0 console errors |
| **MySQL Read Replica** | `SHOW REPLICA STATUS` | **NOT CONFIGURED** | Single-node local MySQL; `DB_READ_HOST` unset |
| **Standby / Auto-Failover** | Infrastructure Probe | **NOT CONFIGURED** | No Standby DB or failover orchestrator provisioned |
| **Cloud Backup Storage** | Infrastructure Probe | **NOT CONFIGURED** | Local `mysqldump.exe` schema check OK; cloud target & encryption N/A |
