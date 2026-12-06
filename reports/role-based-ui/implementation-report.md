# Role-Based UI Implementation Report

**Project:** AI Pharmacy Inventory Management System  
**Date:** 2026-12-06  
**Scope:** Four distinct, live-API-driven role experiences (`Admin`, `Manager`, `Pharmacist`, `Inventory Staff`) in `frontend/web-dashboard` without weakening backend RBAC or altering AI agent logic.

---

## 1. Summary of Implemented Changes

| File | Role / Purpose |
| :--- | :--- |
| `frontend/web-dashboard/src/components/RoleGuard.jsx` | Route-level frontend guard displaying an Access Denied screen with a back-to-dashboard action for unauthorized roles. |
| `frontend/web-dashboard/src/components/Sidebar.jsx` | Role-specific navigation menus for `admin`, `manager` / `branch_manager`, `pharmacist`, and `inventory_staff`. |
| `frontend/web-dashboard/src/App.jsx` | Wrapped protected routes with `<RoleGuard>` and registered `/notifications` and `/profile`. |
| `frontend/web-dashboard/src/pages/Dashboard.jsx` | Implemented 4 distinct role dashboards (`Admin`, `Branch Manager`, `Pharmacist`, `Inventory Staff`) with role-appropriate KPI `StatCard`s, Quick Actions, and the centralized `AdminActionCenter`. |
| `frontend/web-dashboard/src/components/AdminActionCenter.jsx` | Centralized Admin Action Center displaying critical AI alerts, live agent telemetry, notifications, pending transfers, pending purchases, and AI recommendations with approve/reject/dismiss actions. |
| `frontend/web-dashboard/src/pages/Sales.jsx` | Pharmacist Point-of-Sale & Returns workspace (`Register Sale (POS)`, `History & Returns`, `Sales Analytics`) using FEFO batch selection. |
| `frontend/web-dashboard/src/pages/Operations.jsx` | Added `?tab=transfers\|purchases\|receiving` query support, `WorkflowStepper` lifecycle indicator, and `Receiving & Shipments` tab; hid Approve/Reject buttons from non-approver roles and guarded `getBranches()` behind `approver`. |
| `frontend/web-dashboard/src/pages/AiMonitoringCenter.jsx` | Added `useSearchParams()` `?tab=` sync (`overview\|alerts\|audit\|simulation\|analytics\|settings`). |
| `frontend/web-dashboard/src/pages/Notifications.jsx` | Notifications Center supporting individual and bulk mark-as-read (`markNotificationRead`, `markAllNotificationsRead`) and alert viewing. |
| `frontend/web-dashboard/src/pages/Profile.jsx` | User Profile page with Change Password modal. |
| `frontend/web-dashboard/src/services/pharmacyApi.js` | Added `getSalesHistory`, `createSale`, `returnSale`, `receivePurchase`, `completeTransfer`, `markAllNotificationsRead`, and guarded `/branches` calls in `getSalesAnalytics` for non-admin/non-manager roles. |

---

## 2. Role-to-Page Permission Matrix

Backend RBAC (`authorizeRoles`, branch isolation via `resolveScopedBranchId`) remains the ultimate source of truth; frontend `<RoleGuard>` and `Sidebar.jsx` mirror these permissions:

| Route | Admin (`admin` / `super_admin`) | Branch Manager (`manager` / `branch_manager`) | Pharmacist (`pharmacist`) | Inventory Staff (`inventory_staff`) |
| :--- | :---: | :---: | :---: | :---: |
| `/` (Dashboard) | All-Branch + Action Center | Branch KPIs + Approvals | Branch KPIs + POS Shortcuts | Branch KPIs + Warehouse Shortcuts |
| `/branches` | Allowed | Denied (`RoleGuard`) | Denied (`RoleGuard`) | Denied (`RoleGuard`) |
| `/users` | Allowed | Denied (`RoleGuard`) | Denied (`RoleGuard`) | Denied (`RoleGuard`) |
| `/inventory` | Allowed | Allowed | Read-Only / Denied Edit | Allowed |
| `/medicines` | Allowed | Allowed | Allowed | Allowed |
| `/sales` | Allowed | Allowed | Allowed (POS + Returns) | Denied (`RoleGuard`) |
| `/operations` | Allowed (Approve/Reject) | Allowed (Approve/Reject) | Denied (`RoleGuard`) | Allowed (Request + Receive Only) |
| `/recommendations` | Allowed | Allowed | Denied (`RoleGuard`) | Denied (`RoleGuard`) |
| `/ai-monitoring` | Allowed | Denied (`RoleGuard`) | Denied (`RoleGuard`) | Denied (`RoleGuard`) |
| `/reports` | Allowed | Allowed | Denied (`RoleGuard`) | Denied (`RoleGuard`) |
| `/notifications` | Allowed | Allowed | Allowed | Allowed |
| `/profile` | Allowed | Allowed | Allowed | Allowed |

---

## 3. Bugs Discovered & Fixed During Verification

1. **Fatal React Crash on `/` (`Dashboard.jsx`)**
   - **Cause:** `StatCard` in `frontend/web-dashboard/src/components/ui.jsx` expects `title`, `subtitle`, `accent`, and a JSX element `icon={<Icon size={18} />}`. `Dashboard.jsx` passed `label`, `sub`, `tone`, and a component reference (`icon={Building2}`), causing React error `Objects are not valid as a React child`.
   - **Fix:** Updated all `StatCard` usages across Admin, Manager, Pharmacist, and Inventory Staff dashboards in `Dashboard.jsx` to pass `title`, `subtitle`, `accent`, and JSX `icon={<Icon size={18} />}`.
2. **Spurious HTTP `403` Calls to `/api/branches` on Non-Admin/Non-Manager Roles**
   - **Cause:** `getSalesAnalytics()` in `pharmacyApi.js` and `loadAll()` in `Operations.jsx` unconditionally called `/branches`, triggering `403 Forbidden` responses when visited by `pharmacist` (`/sales`) or `inventory_staff` (`/operations`).
   - **Fix:** Guarded `/branches` in `getSalesAnalytics()` behind `['admin', 'super_admin', 'manager', 'branch_manager']` and guarded `getBranches()` in `Operations.jsx` behind `approver`.

---

## 4. Verification Results

| Check | Status | Details |
| :--- | :---: | :--- |
| Frontend Production Build (`cd frontend\web-dashboard; npm run build`) | **PASS** | Exited with code `0`; built 2,251 modules (`dist/assets/index-CoeEht1e.js`). |
| Backend Unit & Integration Tests (`cd backend; npm test`) | **PASS** | 70 tests across 16 suites: `70 pass`, `0 fail`, `0 skipped`. |
| Live Browser E2E — **Manager** (`manager.main@pharmacy.local`) | **PASS** | `/` rendered cleanly with 6/6 KPI `StatCard`s, Refresh button, Quick Workspace Shortcuts, `/notifications`, `/profile`, `0` console errors, `0` HTTP >=400 errors. |
| Live Browser E2E — **Pharmacist** (`pharm.main@pharmacy.local`) | **PASS** | `/` rendered `"Pharmacist Desk — Assigned Branch"` with 4/4 KPI `StatCard`s, Quick Actions, and `/sales` (`Register Sale (POS)`, `History & Returns (100)`, `Sales Analytics`); `0` console errors, `0` HTTP 403/500 errors, `0` `/api/branches` calls. |
| Live Browser E2E — **Inventory Staff** (`staff.zamalek@pharmacy.local`) | **PASS** | `/` rendered `"Warehouse & Stock Desk — Assigned Branch"` with 6/6 KPI `StatCard`s, Quick Workflows, and `/operations` (`Transfers (4)`, `Purchases (1)`, `Receiving & Shipments (2)`, `WORKFLOW LIFECYCLE` stepper on Transfer `#8`, hidden Approve/Reject buttons); `0` console errors, `0` HTTP 403/500 errors, `0` `/api/branches` calls. |
| Live Browser E2E — **Admin** | **NOT TESTED** | `/login` has no quick-login buttons and no Admin credentials were supplied during the browser verification run. |

---

## 5. Remaining Limitations

- **Admin Live Browser Walkthrough:** Admin-specific UI components (`AdminActionCenter`, `/branches`, `/users`, `/ai-monitoring`) compiled cleanly in `npm run build`, but were not interactively exercised in the live browser session due to missing Admin credentials in the automated browser test run.
- **Minor Playwright Selector Note:** On Pharmacist `/`, `Open Sales & Returns POS` wraps `<Button>` inside `<Link>`, which required `force: true` for Playwright's hit-test check (`no_own_hit_point` on the `<a>` element); standard user mouse clicks work normally.
