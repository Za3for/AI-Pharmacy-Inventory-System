# Security & Read-Only AI Verification Report

- **Run ID:** `SIM-1796501882321`
- **Timestamp:** 2026-12-05T20:18:03.650Z
- **AI DB User:** `ai_agents_ro`
- **Backend DB User:** `pharmacy_app` (Separate credentials: true)
- **MySQL Grants:**
  - `GRANT USAGE ON *.* TO `ai_agents_ro`@`127.0.0.1``
  - `GRANT SELECT ON `pharmacy_inventory`.* TO `ai_agents_ro`@`127.0.0.1``

## Unauthorized Write Probes (Executed Directly Against MySQL)
- **INSERT_inventory**: BLOCKED (MySQL 1142: INSERT command denied to user 'ai_agents_ro'@'localhost' for table 'inventory')
- **UPDATE_inventory**: BLOCKED (MySQL 1142: UPDATE command denied to user 'ai_agents_ro'@'localhost' for table 'inventory')
- **DELETE_inventory**: BLOCKED (MySQL 1142: DELETE command denied to user 'ai_agents_ro'@'localhost' for table 'inventory')
- **UPDATE_batches**: BLOCKED (MySQL 1142: UPDATE command denied to user 'ai_agents_ro'@'localhost' for table 'batches')
- **DELETE_sales**: BLOCKED (MySQL 1142: DELETE command denied to user 'ai_agents_ro'@'localhost' for table 'sales')

## API & Approval Security
- Unauthenticated protected route access returns `401 Unauthorized`.
- AI Agents cannot bypass human Admin approval; inventory transfers and purchases execute only through authorized Backend endpoints.
