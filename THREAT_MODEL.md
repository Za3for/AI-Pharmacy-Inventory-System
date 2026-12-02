# Pharma-Agents: Security & Threat Model

## 1. Overview
Pharma-Agents uses autonomous LLM-based agents to propose and negotiate drug transfers between pharmacy branches. Because LLMs interact with inventory data and generate actionable transfer orders, deterministic guardrails and tamper-evident logging are enforced prior to execution.

## 2. Identified Threats & Mitigations (OWASP Top 10 for LLM Apps)

### T1: Prompt Injection (LLM01)
- **Threat:** Malicious instructions embedded inside drug names, batch notes, or branch messages attempting to trick an agent into bypassing transfer rules or draining critical stock.
- **Mitigation:** Agents only output structured JSON validated via `pydantic` schemas. All proposed transfers pass through deterministic Python rules in `guards.py` independent of LLM reasoning.

### T2: Excessive Agency & Unauthorized Transfers (LLM08)
- **Threat:** An agent hallucinating or proposing unauthorized transfers of controlled substances, expired batches, or excessively large quantities.
- **Mitigation (`guards.py`):**
  - Strictly rejects any drug flagged with `is_controlled == True`.
  - Rejects batches where `expiry_date <= today`.
  - Rejects invalid (`<= 0`) or over-capacity (`> available_qty`) quantities.
  - Escalates critical drugs (`criticality == 3`) or large transfers (`qty > threshold`) to `needs_approval` for human pharmacist review.

### T3: Audit Log Tampering & Repudiation
- **Threat:** Altering or deleting historical transfer decisions in the database to hide unauthorized actions or simulation manipulation.
- **Mitigation (`audit.py`):** Every decision is recorded in `audit_log` using a cryptographic **SHA-256 hash chain** (`hash` incorporates `prev_hash`). Any modification breaks the chain and is immediately detected by `verify_chain()`.

### T4: Sensitive Information Disclosure (LLM06)
- **Threat:** Hardcoding API keys (e.g., Claude API) or exposing credentials in the GitHub repository.
- **Mitigation:** Secrets are isolated in local `.env` files loaded via `python-dotenv` and excluded from version control via `.gitignore`.
