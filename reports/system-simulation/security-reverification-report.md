# Security Re-Verification Report

- **Verification Timestamp:** 2026-12-05T22:18:04+02:00
- **Run ID:** `SIM-1796501882321`

## 1. AI Read-Only Database Security
- **[INFORMATIONAL] MySQL Grants Verified:** `ai_agents_ro@127.0.0.1` holds strictly `GRANT SELECT ON pharmacy_inventory.*` (no `INSERT`, `UPDATE`, `DELETE`, `ALTER`, `DROP`, or `ALL PRIVILEGES`).
- **[INFORMATIONAL] Live MySQL Write Probes (5/5 Blocked with Error `1142`):**
  - `INSERT INTO inventory ...` → Denied (`1142`)
  - `UPDATE inventory ...` → Denied (`1142`)
  - `DELETE FROM inventory ...` → Denied (`1142`)
  - `UPDATE batches ...` → Denied (`1142`)
  - `DELETE FROM sales ...` → Denied (`1142`)

## 2. Subprocess Credential Isolation
- **[HIGH — FIXED & VERIFIED] Node.js → Python Env Inheritance:**
  - Previously, Python CLI scripts read `os.getenv("DB_USER")` before `AI/.env`, allowing inherited `pharmacy_app` credentials when spawned by Backend.
  - **Fix 1:** `AI/run_audit_cli.py` and `AI/run_simulation_cli.py` prioritize `AI/.env` (`ai_agents_ro`) over inherited process env.
  - **Fix 2:** `backend/src/features/audits/audit.service.js` and `backend/src/features/simulation/simulation.service.js` explicitly strip `DB_*`, `JWT_SECRET`, and `ADMIN_SETUP_SECRET` from child process `env`.
  - **Regression Test:** `AI/tests/test_ai_security_regression.py` passed (`1/1`).

## 3. Remaining Security Observations
- **[MEDIUM] `AI/run_chatbot_service.py` & `AI/run_agents_job.py` Env Loading:** Both call `connect_from_env()` in `AI/src/pharmacy_ai/data_access/sql_repository.py`, which reads `os.environ["DB_USER"]` directly. When launched standalone using `AI/.env` (`ai_agents_ro`), they are read-only; however, if ever spawned from a process with `DB_USER=pharmacy_app` in `os.environ`, that env must be sanitized just like `audit.service.js`.
- **[INFORMATIONAL] Human Approval Workflow:** Verified that AI agents cannot execute transfers or purchases directly; only authorized Backend endpoints (`/api/recommendations/:id/approve`, `/api/audits/.../approve`) execute inventory mutations inside atomic transactions.
