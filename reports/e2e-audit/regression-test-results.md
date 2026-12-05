# Regression Test Results

All suites executed **after** the final code fixes:

| Suite | Command | Result |
|---|---|---|
| Backend Unit + Security Regression | `cd backend; npm run test:unit` | **55 / 55 PASS** (`0` fail) |
| Backend Integration | `cd backend; npm run test:integration` | **15 / 15 PASS** (`0` fail) |
| Live RBAC, Isolation & Chatbot Audit | `cd backend; node tests/integration/e2e-rbac-live-audit.js` | **44 / 44 RBAC PASS + 4 / 4 Chatbot + 4 / 4 Edge Cases** (`0` findings) |
| AI Security Regression | `cd AI; pytest tests/test_ai_security_regression.py` | **1 / 1 PASS** |
| AI Full Python Suite (prior run, unchanged `AI/src`) | `cd AI; pytest -q` | **75 PASS, 1 XFAILED** |
| Live 3-Agent Pipeline (`ai_agents_ro`) | `cd AI; python run_audit_cli.py --scope FULL_INVENTORY` | **PASS** (`271` findings → `17` recs → `17` validations) |
| 12-Scenario System Simulation | `cd backend; node src/features/simulation/simulation.service.js` | **9 PASS, 0 FAIL, 3 BLOCKED** |
| Frontend Production Build | `cd frontend/web-dashboard; npm run build` | **PASS** (`exit code 0`) |
