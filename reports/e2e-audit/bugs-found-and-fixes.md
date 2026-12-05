# Bugs Found and Fixes

| Severity | Issue | Root Cause | Fix Applied | Verification |
|---|---|---|---|---|
| **CRITICAL** | AI subprocesses could inherit Backend's read-write `DB_USER` (`pharmacy_app`) | `AI/run_audit_cli.py` checked `os.getenv("DB_USER")` before `AI/.env`, and Node.js `execFileAsync` passed `process.env` | Prioritized `AI/.env` (`ai_agents_ro`) in `run_audit_cli.py` & `run_simulation_cli.py`; stripped `DB_*`, `JWT_SECRET`, `ADMIN_SETUP_SECRET` in `audit.service.js` & `simulation.service.js` | **PASS** (`test_ai_security_regression.py` + `SIM-1796501882321` `TEST_5`) |
| **HIGH** | Admin inventory view locked to Branch 1 (`Nasr City`) | `resolveScopedBranchId` fell back to `user.branchId` even when `requireBranch=false` | Returned `requestedBranchId ?? null` for `admin` when `!requireBranch` in `branch-scope.js` | **PASS** (`branch-scope-and-security.test.js` + `e2e-rbac-live-audit.js`) |
| **HIGH** | Inventory branch dropdown filter ignored | `inventoryApi.js` sent `?branchId=` instead of `?branch_id=` | Mapped `branchId` / `branch_id` to `branch_id` in `inventoryApi.js` | **PASS** (`npm run build` + live `/api/inventory?branch_id=2`) |
| **MEDIUM** | Branches page showed `0` units/batches/low-stock | `Branches.jsx` summed `getMedicines()` instead of branch inventory | Added SQL aggregations in `branch.repository.js` and mapped in `pharmacyApi.js` & `Branches.jsx` | **PASS** (`npm run build` + `e2e-rbac-live-audit.js`) |
| **MEDIUM** | Non-admin branch staff could not see `/operations` in Sidebar | `Sidebar.jsx` gated `/operations` behind `isAdmin` while backend allowed `manager` & `inventory_staff` | Enabled `/operations` in `Sidebar.jsx` for all operational roles | **PASS** (`npm run build`) |
| **LOW** | Team Lanyard Rail clipped leftmost card on overflow | `TeamLanyardRail.css` used `justify-content: center` | Updated to `justify-content: safe center` + `scroll-padding-inline: 28px` | **PASS** (`npm run build`) |
