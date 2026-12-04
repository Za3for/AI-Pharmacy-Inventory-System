"""HTTP service for the backend's `AI_CHATBOT_URL` hook (Agent 3 chatbot, strictly read-only, no LLM).

Contract (see backend/src/features/chatbot/chatbot.service.js):
    POST /   {"question": str, "context": {"userId", "roleName", "branchId"}}   ->   {"answer": str, "data": {...}}
Header `X-Agent-Api-Key` is checked against AI_AGENT_API_KEY when that variable is set.
Questions are routed to the deterministic read-only tools by keyword (English + Arabic). Branch scoping comes from
`context.branchId`; admins (branchId null) may name a branch in the question ("branch 2").
"""
from __future__ import annotations

import hmac
import json
import os
import re
from datetime import date
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

from pharmacy_ai.chatbot import get_batch_status, get_branch_alerts, get_data_quality_summary, get_inventory_status
from pharmacy_ai.config import PolicyConfig, load_policy_config
from pharmacy_ai.data_access.repository import InventoryReadRepository

_ALERT_WORDS = ("alert", "تنبيه", "low stock", "shortage", "نقص", "expir", "منتهي", "انتهاء", "surplus", "فائض")
_BATCH_WORDS = ("batch", "دفعة", "تشغيلة", "باتش")
_QUALITY_WORDS = ("data quality", "جودة البيانات", "quality")
_STATUS_WORDS = ("stock", "inventory", "status", "demand", "مخزون", "رصيد", "كمية", "طلب", "عجز", "deficit")


def _find_branch(question: str, context_branch: Any, repo: InventoryReadRepository) -> str | None:
    if context_branch not in (None, ""):
        return str(context_branch)  # branch-scoped users can never look at another branch
    match = re.search(r"(?:branch|فرع)\s*#?\s*(\d+)", question, re.IGNORECASE)
    if match and any(b.branch_id == match.group(1) for b in repo.get_branches()):
        return match.group(1)
    lowered = question.lower()
    for branch in repo.get_branches():
        if branch.name.lower() in lowered:
            return branch.branch_id
    return None


def _find_medicine(question: str, repo: InventoryReadRepository):
    lowered = question.lower()
    medicines = sorted(repo.get_medicines(), key=lambda m: -len(m.name))
    for med in medicines:
        if med.name.lower() in lowered or (med.code and med.code.lower() in lowered):
            return med
    match = re.search(r"(?:medicine|drug|دواء|صنف)\s*#?\s*(\d+)", question, re.IGNORECASE)
    if match:
        return next((m for m in medicines if m.medicine_id == match.group(1)), None)
    return None


def answer_question(question: str, context: dict[str, Any] | None, repo: InventoryReadRepository,
                    config: PolicyConfig, as_of: date) -> dict[str, Any]:
    """Pure function: read-only answer for one question."""
    question = (question or "").strip()
    if not question:
        return {"answer": "Please ask a question about stock, alerts, batches or data quality.", "data": {}}
    context = context or {}
    lowered = question.lower()
    branch_id = _find_branch(question, context.get("branchId"), repo)
    medicine = _find_medicine(question, repo)

    if any(w in lowered for w in _QUALITY_WORDS):
        summary = get_data_quality_summary(repo, as_of)
        return {"answer": "Read-only data quality summary attached.", "data": summary.model_dump(mode="json")}

    if branch_id is None:
        return {"answer": "Which branch? Please mention it, e.g. 'branch 2'.", "data": {}}

    if medicine is not None and any(w in lowered for w in _BATCH_WORDS):
        result = get_batch_status(repo, config, branch_id, medicine.medicine_id, as_of)
        lines = [f"{b.batch_id}: {b.availability.value}, qty {b.quantity:g}, expires {b.expiry_date}" for b in result.batches]
        return {"answer": f"{medicine.name} at branch {branch_id}: " + ("; ".join(lines) or "no batches."),
                "data": result.model_dump(mode="json")}

    if medicine is not None and (any(w in lowered for w in _STATUS_WORDS) or not any(w in lowered for w in _ALERT_WORDS)):
        result = get_inventory_status(repo, config, branch_id, medicine.medicine_id, as_of)
        s = result.stock
        add = result.demand.average_daily_demand
        text = (f"{medicine.name} at branch {branch_id}: on hand {s.base_available_stock:g}, effective {s.effective_available_stock:g}, "
                f"average daily demand {'unknown' if add is None else f'{add:.2f}'}, target {'n/a' if s.target_stock is None else f'{s.target_stock:g}'}, "
                f"deficit {'n/a' if s.deficit is None else f'{s.deficit:g}'}, surplus {'n/a' if s.surplus is None else f'{s.surplus:g}'}.")
        return {"answer": text, "data": result.model_dump(mode="json")}

    result = get_branch_alerts(repo, config, branch_id, as_of, medicine.medicine_id if medicine else None)
    by_type: dict[str, int] = {}
    for alert in result.alerts:
        by_type[alert.alert_type.value] = by_type.get(alert.alert_type.value, 0) + 1
    summary = ", ".join(f"{k}: {v}" for k, v in sorted(by_type.items())) or "no alerts"
    top = [f"{a.alert_type.value} medicine {a.medicine_id} ({a.severity.value})" for a in result.alerts[:5]]
    return {"answer": f"Branch {branch_id} — {summary}." + (" Top: " + "; ".join(top) + "." if top else ""),
            "data": {"counts": by_type, "alerts": [a.model_dump(mode="json") for a in result.alerts[:50]]}}


def make_server(repo_factory: Callable[[], tuple[InventoryReadRepository, Callable[[], None]]], host: str = "0.0.0.0", port: int = 8001,
                api_key: str | None = None, config: PolicyConfig | None = None) -> ThreadingHTTPServer:
    config = config or load_policy_config()

    class Handler(BaseHTTPRequestHandler):
        def _send(self, code: int, body: dict[str, Any]) -> None:
            raw = json.dumps(body).encode("utf-8")
            self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(raw)))
            self.end_headers(); self.wfile.write(raw)

        def do_GET(self) -> None:  # noqa: N802
            self._send(200, {"status": "ok"}) if self.path == "/health" else self._send(404, {"error": "not found"})

        def do_POST(self) -> None:  # noqa: N802
            if api_key and not hmac.compare_digest(self.headers.get("X-Agent-Api-Key", ""), api_key):
                return self._send(401, {"error": "invalid agent key"})
            try:
                payload = json.loads(self.rfile.read(int(self.headers.get("Content-Length", "0") or 0)) or b"{}")
            except (ValueError, json.JSONDecodeError):
                return self._send(400, {"error": "invalid JSON"})
            repo, close = repo_factory()
            try:
                self._send(200, answer_question(str(payload.get("question", "")), payload.get("context"), repo, config, date.today()))
            except Exception as error:  # the backend falls back to its built-in assistant on non-2xx
                self._send(500, {"error": type(error).__name__})
            finally:
                close()

        def log_message(self, *args: Any) -> None:
            return

    return ThreadingHTTPServer((host, port), Handler)
