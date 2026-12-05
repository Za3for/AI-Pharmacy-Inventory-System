# Live Integration Matrix

| Component | Connected To | Verification | Result |
|---|---|---|---|
| **Frontend** | **Backend (`:5000`)** | Real HTTP API calls (`apiClient.js`, `/api/health`, `/api/branches`, `/api/inventory`, `/api/simulation/*`) | **PASS** |
| **Backend** | **MySQL (`pharmacy_inventory`)** | Live read/write transactions (`55` unit + `15` integration + `44` live RBAC checks) | **PASS** |
| **Monitoring Agent** | **Database (`ai_agents_ro`)** | Live `run_audit_cli.py` read-only scan (`5` branches, `40` meds, `271` findings) | **PASS** |
| **Decision Agent** | **Monitoring Output** | Actual N2/N3 → Decision pipeline (`17` recommendations generated) | **PASS** |
| **Validation Agent** | **Decision Output** | Actual Decision → Validation (`17` validations + 4/4 unsafe proposals blocked in simulation) | **PASS** |
| **Chatbot (`:8001`)** | **Database (`ai_agents_ro`)** | Live HTTP `/api/chatbot/ask` queries for Admin & Pharmacist + prompt-injection probe | **PASS** |
| **Approval Workflow** | **Backend / Database** | Authorized Admin approval executes atomic transaction; non-admin `403` | **PASS** |
| **Dashboard** | **Backend** | Real MySQL aggregations (`Branches.jsx`, `Inventory.jsx`, `Recommendations.jsx`, `AiAuditPanel.jsx`) | **PASS** |
