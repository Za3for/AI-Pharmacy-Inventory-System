# AI Pharmacy Inventory System

> **Multi-Branch Pharmacy Inventory Management & Agentic AI Decision Support System**  
> Built for **AI Summit 2026 Hackathon** (Arab Open University) — *Track: Agentic AI & Autonomous Intelligent Systems*

[![Live Demo](https://img.shields.io/badge/Live%20Demo-Vercel-black?style=for-the-badge&logo=vercel)](https://ai-pharmacy-inventory-system-one.vercel.app)
[![GitHub](https://img.shields.io/badge/GitHub-Repository-181717?style=for-the-badge&logo=github)](https://github.com/Za3for/AI-Pharmacy-Inventory-System)

---

## Overview

**AI Pharmacy Inventory System** is an end-to-end, multi-branch pharmacy inventory platform that combines transactional stock & FEFO (First-Expired, First-Out) operations with a **3-Agent Autonomous AI Pipeline** and a **Read-Only AI Assistant**.

Instead of relying on manual spreadsheets or reactive restocking, the system continuously monitors stock levels, expiry risks, and sales velocity across all branches—automatically proposing inter-branch stock transfers (from surplus branches to deficit branches) and supplier purchase orders, with human-in-the-loop approval and strict database isolation.

---

## Deployment, Isolation & Environment Setup

- **Live Web Dashboard:** [https://ai-pharmacy-inventory-system-one.vercel.app](https://ai-pharmacy-inventory-system-one.vercel.app)
- **Customer Isolation Architecture (Dedicated DB per Chain):** Each pharmacy group (2–5+ branches) runs on its own isolated MySQL database instance and credentials. Demo environments are strictly separated from production (`ALLOW_DEMO_SEED` is rejected automatically when `NODE_ENV=production`).
- **Credentials & Secrets:** Never commit credentials to Git or documentation. Configure all secrets via environment variables (`.env` locally, Railway/Vercel Variables in cloud):
  - Backend: see [`backend/.env.example`](./backend/.env.example) (`DB_*`, `JWT_SECRET`, `ETA_ENCRYPTION_KEY`, `AI_AGENT_API_KEY`, `INITIAL_ADMIN_SETUP_SECRET`).
  - AI Service: see [`AI/.env.example`](./AI/.env.example) (`DB_*` using read-only `ai_agents_ro`, `GEMINI_API_KEY`, `AI_AGENT_API_KEY`).
  - Frontend: see [`frontend/web-dashboard/.env.example`](./frontend/web-dashboard/.env.example) (`VITE_API_URL`, `VITE_USE_MOCK=false`).
- **Bootstrap First Admin:** Use `POST /api/auth/setup-admin` with `INITIAL_ADMIN_SETUP_SECRET` (locks permanently after the first admin is created). For local development demo data only, run `ALLOW_DEMO_SEED=true npm run seed:demo` (blocked in production).

---

## Key Features

### 1. 3-Agent AI Pipeline (`AI/`)
- **Agent 1 — Monitoring Agent:** Scans multi-branch inventory snapshots for low-stock alerts, stockouts, and near-expiry batches.
- **Agent 2 — Decision Agent:** Computes deterministic demand estimates, surplus/deficit balances, **FEFO-aware inter-branch transfer recommendations**, and **supplier purchase suggestions**.
- **Agent 3 — Validation Agent:** Audits and validates every recommendation against business policy rules (`AI/config/policy_config.json`) with full `calculation_trace`, `algorithm_version`, and `snapshot_at` provenance.

### 2. Read-Only AI Chatbot & Security Isolation
- AI agents and the chatbot connect to MySQL using a dedicated **`ai_agents_ro`** account restricted strictly to **`SELECT`** privileges (zero `INSERT`/`UPDATE`/`DELETE` permissions at the database layer).
- Protected against SQL/prompt injection and enforces role-based & branch-scoped visibility.

### 3. Multi-Branch Operations & RBAC (`backend/` & `frontend/web-dashboard/`)
- **4 Role-Based Access Control (RBAC) Tiers:** `admin`, `manager`, `pharmacist`, and `inventory_staff` with strict backend enforcement and branch isolation.
- **POS Sales & FEFO Deduction:** Automatically deducts from the earliest-expiring valid batch and supports sales returns.
- **Inter-Branch Transfers & Purchase Orders:** Full workflow from AI recommendation or manual request → approval/rejection → receiving and atomic inventory updates.
- **AI Monitoring Center & Simulation CLI:** Run full inventory audits (`AI/run_audit_cli.py`) and resilience simulations (`AI/run_simulation_cli.py`).

---

## System Architecture

```text
┌───────────────────────────┐
│   React + Vite Dashboard  │  (frontend/web-dashboard)
│   Role-Based UI & Charts  │
└─────────────┬─────────────┘
              │ HTTPS / JWT (REST API)
              ▼
┌───────────────────────────┐
│   Node.js / Express API   │  (backend)
│   RBAC, POS, Transfers,   │
│   Purchases, Audit Logs   │
└──────┬─────────────┬──────┘
       │             │
       │ R/W         │ Subprocess / HTTP
       ▼             ▼
┌────────────┐ ┌───────────────────────────────────┐
│   MySQL    │ │  Python AI Engine (AI/)           │
│  Database  │◄┤  • 3-Agent Pipeline (RO: SELECT)  │
│ (database/)│ │  • Read-Only Chatbot (:8001)      │
└────────────┘ └───────────────────────────────────┘
```

---

## Tech Stack

- **Frontend:** React 19, Vite 8, React Router 7, Lucide React
- **Backend:** Node.js, Express 5, MySQL2, JWT (`jsonwebtoken`), `bcryptjs`, `helmet`, `cors`, `express-rate-limit`
- **AI & Decision Logic:** Python 3.11+, Pydantic, deterministic FEFO & demand algorithms, `pytest`
- **Database:** MySQL (`database/schema.sql`, `database/seed.sql`, `database/demo_seed.sql`)

---

## Project Structure

```text
AI-Pharmacy-Inventory-System/
├── AI/                        # Python 3-Agent pipeline, deterministic logic, chatbot & evals
│   ├── config/                # Policy configuration
│   ├── docs/                  # Data dictionary, quality & integration docs
│   ├── src/                   # Core agents, algorithms & chatbot service
│   └── tests/                 # Pytest unit & security regression tests
├── backend/                   # Express 5 REST API, RBAC middleware, services & repositories
│   ├── src/                   # Controllers, routes, services, scripts (seed-demo)
│   └── tests/                 # Unit, integration & Postman/Newman suites
├── database/                  # MySQL schema, seed, and demo seed SQL scripts
├── docs/                      # API documentation & Postman collection
├── frontend/web-dashboard/    # React 19 + Vite SPA dashboard
├── reports/                   # E2E audit, verification, and readiness reports
├── DEPLOY_DEMO.md             # Cloud deployment & demo seeding guide
└── THREAT_MODEL.md            # Security threat model & controls
```

---

## Local Setup

### 1. Database (`MySQL`)
Create the database and load the schema and seed data from `database/schema.sql` and `database/seed.sql`.

### 2. Backend (`backend/`)
```bash
cd backend
npm install
cp .env.example .env   # Configure DB credentials, JWT_SECRET, CORS_ORIGIN
npm run seed:demo      # Optional: reset demo scenario data
npm start              # Runs on http://localhost:5000
```

### 3. AI Engine (`AI/`)
```bash
cd AI
python -m venv .venv
# Windows: .venv\Scripts\Activate.ps1 | Linux/macOS: source .venv/bin/activate
pip install -e ".[dev,mysql]"
python run_chatbot_service.py   # Runs read-only chatbot service
```

### 4. Frontend (`frontend/web-dashboard/`)
```bash
cd frontend/web-dashboard
npm install
cp .env.example .env   # Set VITE_API_URL=http://localhost:5000/api and VITE_USE_MOCK=false
npm run dev            # Runs on http://localhost:5173
```

---

## Testing & Verification

- **Backend Unit & Integration Tests:**
  ```bash
  cd backend
  npm run test:unit
  npm run test:integration
  ```
- **AI Python & Security Regression Tests:**
  ```bash
  cd AI
  pytest -q
  ```
- **Frontend Production Build:**
  ```bash
  cd frontend/web-dashboard
  npm run build
  ```

For cloud deployment instructions (Render / Railway + Vercel / Netlify + Managed MySQL), see [`DEPLOY_DEMO.md`](./DEPLOY_DEMO.md).
