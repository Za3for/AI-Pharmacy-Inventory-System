# Workflow Test Results

| Workflow | Verification Method | Status | Evidence |
|---|---|---|---|
| **A. Auth & User Management** | `api.test.js` + `e2e-rbac-live-audit.js` | **PASS** | Login, wrong password `401`, pending/inactive `403`, rate-limit, brute-force lock, user create/approve/cleanup verified |
| **B. Branch Management** | `api.test.js` + `branch.repository.js` | **PASS** | Branch list/create/status/availability verified; live stock & manager aggregation added |
| **C. Medicine & Batch Management** | `pharmacy-api.test.js` | **PASS** | Duplicate category/barcode/batch rejection, FEFO batch ordering verified |
| **D. Inventory & Expiry** | `pharmacy-api.test.js` + `run_simulation_cli.py` | **PASS** | Shortage, surplus, near-expiry, expired stock, reserved stock protection verified |
| **E. Sales & Consumption** | `pharmacy-api.test.js` | **PASS** | Sale creation, FEFO deduction, expired batch rejection, sale return, report updates verified |
| **F. Transfers End-to-End** | `ai-transfers-api.test.js` | **PASS** | Recommendation → Notification → Admin Approval → Stock Reservation → Dispatch → Completion verified |
| **G. Purchases End-to-End** | `pharmacy-api.test.js` | **PASS** | Purchase creation → Approval → Partial/Full Receive → Inventory update verified |
| **H. AI Monitoring → Decision → Validation** | `run_audit_cli.py` + `run_simulation_cli.py` | **PASS** | Live 3-agent pipeline: `271` findings → `17` decisions → `17` validations under `ai_agents_ro` |
| **I. Chatbot** | `e2e-rbac-live-audit.js` + `:8001` | **PASS** | 4/4 queries HTTP 200; SQL write prompt-injection blocked by `ai_agents_ro` |
| **J. Dashboards & Reports** | `pharmacy-api.test.js` + `npm run build` | **PASS** | Branch-scoped aggregations & audit logs verified; production build clean |
