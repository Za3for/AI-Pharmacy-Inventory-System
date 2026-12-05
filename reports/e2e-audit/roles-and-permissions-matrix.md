# Roles & Permissions Matrix

Discovered directly from `database/seed.sql`, `backend/src/features/**/*.routes.js`, `frontend/web-dashboard/src/components/Sidebar.jsx`, and `frontend/web-dashboard/src/services/authStore.js`.

| Capability / Endpoint | `admin` | `manager` | `pharmacist` | `inventory_staff` |
|---|---|---|---|---|
| Login / Logout / Profile / Change Password | PASS (All) | PASS (Own) | PASS (Own) | PASS (Own) |
| Manage Users (`/api/users`, `/users`) | PASS | 403 Denied | 403 Denied | 403 Denied |
| Create / Edit / Delete Branches (`/api/branches`) | PASS | View Only (`GET` 200, `POST/PATCH/DELETE` 403) | 403 Denied | 403 Denied |
| View Inventory (`/api/inventory`) | All Branches | Own Branch Only | Own Branch Only | Own Branch Only |
| Adjust Inventory (`/api/inventory/adjust`) | PASS | Own Branch | 403 Denied | Own Branch |
| Manage Medicines (`/api/products/medicines`) | PASS | PASS | 403 Denied | 403 Denied |
| Record Sales & Returns (`/api/sales`) | PASS | Own Branch | Own Branch | 403 Denied |
| Create Transfers & Purchases (`/api/transfers`, `/api/purchases`) | PASS | Own Branch | 403 Denied | Own Branch |
| Approve / Reject Transfers & Purchases | PASS | Own Branch | 403 Denied | 403 Denied |
| Approve / Reject AI Recommendations | PASS | Own Branch | 403 Denied | 403 Denied |
| Escalate Shortage / Send Rec to Admin | PASS | PASS | PASS | PASS |
| View Reports (`/api/reports/*`) | All (+ Audit Logs) | Own Branch (No Audit Logs) | Own Branch (No Audit Logs) | 403 (Hidden in UI) |
| Run Full AI Audit (`POST /api/audits`) | PASS | View Only (`GET` 200, `POST` 403) | 403 Denied | 403 Denied |
| System Simulation Center (`/api/simulation/*`) | PASS | 403 Denied | 403 Denied | 403 Denied |
| AI Chatbot (`POST /api/chatbot/ask`) | All Branches (RO) | Own Branch (RO) | Own Branch (RO) | Own Branch (RO) |
