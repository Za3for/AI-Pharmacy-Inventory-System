# Bug Fix & Regression Report

- **Run ID:** `SIM-1796501882321`
- **Timestamp:** 2026-12-05T20:18:03.650Z

## Issues Discovered & Fixed
1. **Critical AI Subprocess Credential Inheritance (`AI/run_audit_cli.py`, `AI/run_simulation_cli.py`)**
   - **Severity:** Critical (Security)
   - **Root Cause:** When Node.js Backend spawned Python AI CLI subprocesses, `os.getenv("DB_USER")` took precedence over `AI/.env`, causing the Python process to inherit `pharmacy_app` (read-write) instead of `ai_agents_ro` (read-only).
   - **Fix:** Changed credential resolution so `AI/.env` (`ai_agents_ro`) always takes precedence over inherited environment variables.
   - **Regression Verification:** Re-ran `TEST_5_DATABASE_SECURITY` via Backend parent process; `SHOW GRANTS` confirmed `SELECT` only and all 5 write probes were denied with MySQL error `1142`.

2. **Admin Inventory Scope Bug (`backend/src/shared/utils/branch-scope.js`)**
   - **Severity:** High
   - **Root Cause:** `resolveScopedBranchId` fell back to `user.branchId` even when `requireBranch === false` (listing all inventory), causing Admin users assigned to Branch 1 to only see Branch 1 inventory.
   - **Fix:** Return `requestedBranchId ?? null` when `!requireBranch` for `admin` role.
   - **Regression Verification:** Verified via Backend unit/integration suite + live API check.

2. **Inventory Branch Query Parameter Mismatch (`frontend/web-dashboard/src/services/inventoryApi.js`)**
   - **Severity:** High
   - **Root Cause:** Frontend sent `?branchId=` while `inventory.validator.js` validated `req.query.branch_id`.
   - **Fix:** Mapped `branchId` / `branch_id` to `branch_id` in `getInventory()`.
   - **Regression Verification:** Frontend production build succeeded cleanly.

3. **Branches Page Wrong Endpoint for Stock Totals (`frontend/web-dashboard/src/pages/Branches.jsx`, `backend/src/features/branches/branch.repository.js`)**
   - **Severity:** Medium
   - **Root Cause:** `Branches.jsx` summed `getMedicines()` (which has no per-branch stock) instead of branch inventory aggregates, showing `0` units/batches/low-stock.
   - **Fix:** Added aggregated SQL subqueries in `branch.repository.js` (`total_units`, `batch_count`, `low_stock_count`, `manager_name`) and mapped them in `pharmacyApi.js` & `Branches.jsx`.

4. **Read Replica Routing Support Missing (`backend/src/config/env.js`, `backend/src/config/db.js`)**
   - **Severity:** Medium (Architectural Readiness)
   - **Fix:** Added optional `DB_READ_HOST` / `DB_READ_PORT` and `pool.readPool` with automatic fallback to primary `pool`.

5. **Team Lanyard Rail Horizontal Overflow Clipping (`frontend/web-dashboard/src/components/TeamLanyardRail.css`)**
   - **Severity:** Low (UI/UX)
   - **Fix:** Updated `justify-content: center` to `justify-content: safe center` with `scroll-padding-inline: 28px`.
