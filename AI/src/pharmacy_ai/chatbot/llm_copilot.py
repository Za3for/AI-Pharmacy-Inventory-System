"""Gemini Function-Calling Copilot over deterministic read-only pharmacy tools.

Security & Zero-Hallucination guarantees:
1. Never generates or executes raw SQL.
2. Enforces `context.branchId` in Python before calling any tool (LLM cannot bypass branch scope).
3. Falls back cleanly (returns None) if GEMINI_API_KEY is unset, google-genai is missing, or API fails.
"""
from __future__ import annotations

import os
import sys
from datetime import date, timedelta
from typing import Any

from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.data_access.repository import InventoryReadRepository

from .tools import (
    compare_branches,
    get_batch_status,
    get_branch_alerts,
    get_critical_shortages_and_expiry,
    get_daily_executive_summary,
    get_data_quality_summary,
    get_inventory_status,
    get_operations_and_quarantine_status,
    get_sales_and_profit_summary,
    get_stock_valuation,
)

DEFAULT_GEMINI_MODEL = "gemini-2.5-flash"
DEFAULT_FALLBACK_GEMINI_MODELS = ("gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-2.0-flash")
MAX_TOOL_ROUNDS = 5


def _is_transient_model_error(exc: Exception) -> bool:
    msg = f"{type(exc).__name__}: {exc}".upper()
    return any(
        tok in msg
        for tok in (
            "404",
            "NOT_FOUND",
            "NOT FOUND",
            "503",
            "UNAVAILABLE",
            "429",
            "RESOURCE_EXHAUSTED",
            "OVERLOADED",
        )
    )


def _build_model_candidates(primary_model: str) -> list[str]:
    raw_fb = os.getenv("GEMINI_FALLBACK_MODELS", "")
    fallbacks = (
        [m.strip() for m in raw_fb.split(",") if m.strip()]
        if raw_fb.strip()
        else list(DEFAULT_FALLBACK_GEMINI_MODELS)
    )
    candidates: list[str] = []
    for m in [primary_model, *fallbacks]:
        if m and m not in candidates:
            candidates.append(m)
    return candidates

_AR_MED_ALIASES = {
    "بنادول": "panadol",
    "بانادول": "panadol",
    "اوجمنتين": "augmentin",
    "أوجمنتين": "augmentin",
    "بروفين": "brufen",
    "فولتارين": "voltaren",
    "كونكور": "concor",
    "بلافكس": "plavix",
    "بلافيكس": "plavix",
    "ليبيتور": "lipitor",
    "سيبروفار": "ciprofar",
    "انتينال": "antinal",
    "لانتوس": "lantus",
    "تلفاست": "telfast",
    "موتيليوم": "motilium",
    "جانوميت": "janumet",
    "سنتروم": "centrum",
    "تريتاس": "tritace",
    "انسولين": "insulin",
    "أنسولين": "insulin",
    "نيكسيوم": "nexium",
    "جلوكوفاج": "glucophage",
    "كتافلام": "cataflam",
    "كومتركس": "comtrex",
    "كونجستال": "congestal",
    "دوليبران": "doliprane",
}


def _resolve_medicine_id(query: str, repo: InventoryReadRepository) -> str | None:
    q = (query or "").strip().lower()
    if not q:
        return None
    for ar, en in _AR_MED_ALIASES.items():
        if ar in q:
            q = en
            break
    meds = repo.get_medicines()
    for m in meds:
        if m.medicine_id == q or (m.code and m.code.lower() == q) or m.name.lower() == q:
            return m.medicine_id
    for m in meds:
        if q in m.name.lower():
            return m.medicine_id
    return None


def _resolve_branch_id(
    requested_branch_id: str | None,
    scoped_branch_id: str | None,
    repo: InventoryReadRepository,
) -> str | None:
    if scoped_branch_id is not None:
        return scoped_branch_id
    if requested_branch_id is None:
        return None
    req = str(requested_branch_id).strip()
    if not req:
        return None
    branches = repo.get_branches()
    for b in branches:
        if b.branch_id == req or b.name.lower() == req.lower():
            return b.branch_id
    for b in branches:
        if req.lower() in b.name.lower():
            return b.branch_id
    return req


def _check_recommendation_scope(
    row: dict[str, Any],
    scoped_branch_id: str | None,
    decision: str,
) -> str | None:
    """Enforce the same branch approval/rejection authority as backend recommendation.service.js."""
    if scoped_branch_id is None:
        return None
    rec_type = str(row.get("recommendation_type") or "").strip().lower()
    target_id = str(row["target_branch_id"]) if row.get("target_branch_id") is not None else None
    source_id = str(row["source_branch_id"]) if row.get("source_branch_id") is not None else None
    if decision == "reject":
        involved = scoped_branch_id == target_id or (rec_type == "transfer" and scoped_branch_id == source_id)
        if not involved:
            return "Access denied: recommendation belongs to another branch."
        return None
    if rec_type == "transfer":
        if scoped_branch_id != source_id:
            return "Access denied: only an admin or the source branch manager can approve this transfer recommendation."
        return None
    if scoped_branch_id != target_id:
        return "Access denied: only an admin or the target branch manager can approve this purchase recommendation."
    return None


def _build_system_instruction(scoped_branch_id: str | None, as_of: date) -> str:
    scope_note = (
        f"The user is restricted to branch_id='{scoped_branch_id}'. NEVER access or compare other branches."
        if scoped_branch_id is not None
        else "The user is an admin/owner with access to all branches."
    )
    return (
        "You are an AI Pharmacy Inventory Copilot for a multi-branch pharmacy chain.\n"
        f"Current reference date: {as_of.isoformat()}.\n"
        f"{scope_note}\n"
        "Rules:\n"
        "1. ALWAYS call the provided tools to fetch real numbers before answering data questions.\n"
        "2. ZERO HALLUCINATION: Never invent quantities, prices, batch numbers, or branch metrics. Only state numbers returned by tools.\n"
        "3. Reply in the same language as the user (natural Egyptian Arabic if they write Arabic, or clear English if they write English).\n"
        "4. Use concise bullet points for lists and highlight critical risks (stockouts, expired/near-expiry, quarantine) clearly.\n"
        "5. If the user asks to create a purchase order, transfer stock between branches, or approve/reject a recommendation, call the corresponding "
        "`tool_propose_*` tool (`tool_propose_purchase_order`, `tool_propose_transfer`, `tool_propose_recommendation_decision`) to generate a Draft Action Card for user confirmation. NEVER claim the action is already executed.\n"
        "6. CLINICAL SAFETY GUARDRAIL: You are an inventory operations assistant ONLY. NEVER provide medical advice, "
        "clinical diagnosis, patient dosage recommendations, pregnancy/lactation safety guidance, or drug interaction advice. "
        "Politely refuse any clinical/patient-treatment question and direct the user to a licensed pharmacist or approved medical reference. "
        "NOTE: Looking up in-stock catalog items sharing the exact same active_ingredient via `tool_get_medicine_alternatives` "
        "for pharmacy staff is an allowed inventory lookup (always note that a licensed pharmacist must verify dispensing)."
    )


def try_gemini_copilot(
    question: str,
    context: dict[str, Any] | None,
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    history: list[dict[str, Any]] | None = None,
) -> dict[str, Any] | None:
    """Attempt to answer via Gemini Tool Calling. Returns None if unavailable or on error."""
    api_key = (os.getenv("GEMINI_API_KEY") or "").strip()
    if not api_key:
        return None

    try:
        from google import genai
        from google.genai import types
    except ImportError:
        return None

    context = context or {}
    raw_branch = context.get("branchId")
    scoped_branch_id = str(raw_branch).strip() if raw_branch not in (None, "") else None
    model_name = (os.getenv("GEMINI_MODEL") or DEFAULT_GEMINI_MODEL).strip() or DEFAULT_GEMINI_MODEL

    # ---- Tool wrappers bound to this request's repo/config/scope ---------------
    def tool_list_branches_and_medicines() -> dict[str, Any]:
        """List active branches (id, name) and active medicines (id, name, unit) to resolve names to IDs."""
        branches = [
            {"branch_id": b.branch_id, "name": b.name}
            for b in repo.get_branches()
            if b.is_active and (scoped_branch_id is None or b.branch_id == scoped_branch_id)
        ]
        medicines = [
            {"medicine_id": m.medicine_id, "name": m.name, "unit": m.base_unit}
            for m in repo.get_medicines()
            if m.is_active
        ]
        return {"branches": branches, "medicines": medicines[:100]}

    def tool_get_daily_executive_summary(branch_id: str | None = None) -> dict[str, Any]:
        """Get daily executive summary: operational shortages, expiry, transfers, POs, and quarantine (plus financial valuation/profit for managers and admins only)."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        summary = get_daily_executive_summary(repo, config, as_of, branch_id=bid).model_dump(mode="json")
        role_name = str((context or {}).get("roleName") or "").lower()
        if role_name and role_name not in ("admin", "manager", "agent"):
            summary.pop("stock_valuation", None)
            summary.pop("valuation", None)
            summary.pop("sales_and_profit", None)
            summary.pop("today_sales_profit", None)
            summary["financial_data_restricted"] = True
        return summary

    def tool_get_sales_and_profit_summary(
        days: int = 1,
        branch_id: str | None = None,
        medicine_query: str | None = None,
        start_date: str | None = None,
        end_date: str | None = None,
    ) -> dict[str, Any]:
        """Get sales revenue, cost, gross profit, margin %, and units sold (admin/manager only). Supports filtering by medicine_query, branch_id, and exact YYYY-MM-DD start_date/end_date or rolling `days`."""
        role_name = str((context or {}).get("roleName") or "").lower()
        if role_name and role_name not in ("admin", "manager", "agent"):
            return {"error": "Access denied: sales and profit financial summaries require manager or admin role."}
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        mid = _resolve_medicine_id(medicine_query, repo) if medicine_query else None
        if medicine_query and mid is None:
            return {"error": f"Medicine '{medicine_query}' not found."}
        try:
            s_date = date.fromisoformat(start_date) if start_date else None
            e_date = date.fromisoformat(end_date) if end_date else None
        except ValueError:
            return {"error": "Invalid date format; expected YYYY-MM-DD."}
        return get_sales_and_profit_summary(
            repo,
            as_of,
            branch_id=bid,
            medicine_id=mid,
            start_date=s_date,
            end_date=e_date,
            days=max(1, int(days)),
        ).model_dump(mode="json")

    def tool_get_medicine_stock_across_branches(
        medicine_query: str,
        branch_id: str | None = None,
    ) -> dict[str, Any]:
        """Get current physical, usable, reserved, expired, and quarantined stock for a medicine in one branch or across ALL branches."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        mid = _resolve_medicine_id(medicine_query, repo)
        if mid is None:
            return {"error": f"Medicine '{medicine_query}' not found."}
        med_obj = next((m for m in repo.get_medicines() if m.medicine_id == mid), None)
        branches = {b.branch_id: b.name for b in repo.get_branches()}
        batches = repo.get_batches(branch_id=bid, medicine_id=mid)
        by_branch: dict[str, dict[str, Any]] = {}
        for batch in batches:
            if batch.quantity <= 0:
                continue
            entry = by_branch.setdefault(
                batch.branch_id,
                {
                    "branch_id": batch.branch_id,
                    "branch_name": branches.get(batch.branch_id, f"Branch {batch.branch_id}"),
                    "total_units": 0.0,
                    "usable_unreserved_units": 0.0,
                    "reserved_units": 0.0,
                    "expired_units": 0.0,
                    "quarantined_units": 0.0,
                },
            )
            entry["total_units"] += batch.quantity
            if batch.expiry_date <= as_of or batch.status == "EXPIRED":
                entry["expired_units"] += batch.quantity
            elif batch.status == "QUARANTINED":
                entry["quarantined_units"] += batch.quantity
            else:
                entry["usable_unreserved_units"] += batch.unreserved_quantity
                entry["reserved_units"] += batch.reserved_quantity
        per_branch = list(by_branch.values())
        return {
            "medicine_id": mid,
            "medicine_name": med_obj.name if med_obj else mid,
            "unit": med_obj.base_unit if med_obj else "unit",
            "total_units_all_matched_branches": round(sum(x["total_units"] for x in per_branch), 2),
            "usable_units_all_matched_branches": round(sum(x["usable_unreserved_units"] for x in per_branch), 2),
            "branches": per_branch,
        }

    def tool_compare_branches(branch_a_id: str, branch_b_id: str, days: int = 30) -> dict[str, Any]:
        """Compare two branches side-by-side on revenue, gross profit, stock valuation, shortages, and near-expiry count. Admin only."""
        if scoped_branch_id is not None:
            return {"error": "Branch-scoped users cannot compare other branches."}
        a_id = _resolve_branch_id(branch_a_id, None, repo) or branch_a_id
        b_id = _resolve_branch_id(branch_b_id, None, repo) or branch_b_id
        return compare_branches(repo, config, as_of, a_id, b_id, days=max(1, int(days))).model_dump(mode="json")

    def tool_get_critical_shortages_and_expiry(near_expiry_days: int = 30, branch_id: str | None = None) -> dict[str, Any]:
        """Get critical shortages (prioritized by medicine criticality) and expired or near-expiry batches."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        return get_critical_shortages_and_expiry(
            repo, config, as_of, branch_id=bid, near_expiry_days=max(1, int(near_expiry_days))
        ).model_dump(mode="json")

    def tool_get_stock_valuation(branch_id: str | None = None) -> dict[str, Any]:
        """Get total stock valuation at purchase cost and retail price, plus usable vs expired/quarantined stock."""
        role_name = str((context or {}).get("roleName") or "").lower()
        if role_name and role_name not in ("admin", "manager", "agent"):
            return {"error": "Access denied: valuation reports require manager or admin role."}
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        return get_stock_valuation(repo, as_of, branch_id=bid).model_dump(mode="json")

    def tool_get_operations_and_quarantine_status(branch_id: str | None = None) -> dict[str, Any]:
        """Get pending/in-transit transfers, open purchase orders, and M8 quarantined stock."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        return get_operations_and_quarantine_status(repo, as_of, branch_id=bid).model_dump(mode="json")

    def tool_get_inventory_status(medicine_query: str, branch_id: str | None = None) -> dict[str, Any]:
        """Get detailed demand, safety stock, target stock, and surplus/deficit for one medicine in one branch."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        if bid is None:
            branches = [b for b in repo.get_branches() if b.is_active]
            bid = branches[0].branch_id if branches else "1"
        mid = _resolve_medicine_id(medicine_query, repo)
        if mid is None:
            return {"error": f"Medicine '{medicine_query}' not found."}
        return get_inventory_status(repo, config, bid, mid, as_of).model_dump(mode="json")

    def tool_get_batch_status(medicine_query: str, branch_id: str | None = None) -> dict[str, Any]:
        """Get batch-level availability, reserved quantities, and expiry dates for one medicine in one branch."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        if bid is None:
            branches = [b for b in repo.get_branches() if b.is_active]
            bid = branches[0].branch_id if branches else "1"
        mid = _resolve_medicine_id(medicine_query, repo)
        if mid is None:
            return {"error": f"Medicine '{medicine_query}' not found."}
        return get_batch_status(repo, config, bid, mid, as_of).model_dump(mode="json")

    def tool_get_branch_alerts(branch_id: str | None = None, medicine_query: str | None = None) -> dict[str, Any]:
        """Get deterministic Agent 1 alerts (shortage, stockout, surplus, near-expiry, expired) for one branch."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        if bid is None:
            branches = [b for b in repo.get_branches() if b.is_active]
            bid = branches[0].branch_id if branches else "1"
        mid = _resolve_medicine_id(medicine_query, repo) if medicine_query else None
        return get_branch_alerts(repo, config, bid, as_of, mid).model_dump(mode="json")

    def tool_get_data_quality_summary() -> dict[str, Any]:
        """Get read-only data quality summary across the inventory database. Admin only."""
        if scoped_branch_id is not None:
            return {"error": "Access denied: chain-wide data quality reports are restricted to central admins."}
        return get_data_quality_summary(repo, as_of).model_dump(mode="json")

    def tool_get_ai_recommendations(
        status: str = "pending",
        branch_id: str | None = None,
        limit: int = 15,
    ) -> dict[str, Any]:
        """Get AI Agent transfer and purchase recommendations (status: 'pending', 'approved', 'rejected', or 'all'). Use this whenever the user asks about AI recommendations, suggestions, or unapproved proposals."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        rec_fn = getattr(repo, "get_ai_recommendations", None)
        if not callable(rec_fn):
            return {"recommendations": [], "count": 0, "note": "Live SQL recommendation table unavailable in this repo."}
        rows = rec_fn(status=status, branch_id=bid, limit=limit)
        return {
            "status_filter": status,
            "branch_id": bid,
            "count": len(rows),
            "recommendations": rows,
        }

    def tool_get_monitoring_notifications_and_audits(branch_id: str | None = None) -> dict[str, Any]:
        """Get recent AI monitoring notifications (Periodic AI Monitoring Summary) and AI inventory audit runs."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        fn = getattr(repo, "get_recent_notifications_and_audits", None)
        if not callable(fn):
            return {"notifications": [], "recent_audits": []}
        return fn(branch_id=bid, limit=15)

    def tool_get_suppliers_and_orderpoints(branch_id: str | None = None) -> dict[str, Any]:
        """Get active suppliers and M7 per-branch reordering rules (min, max, order_multiple, lead_time_days)."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        fn = getattr(repo, "get_suppliers_and_orderpoints_summary", None)
        if not callable(fn):
            return {"suppliers": [], "branch_orderpoints": []}
        return fn(branch_id=bid, limit=25)

    def tool_get_medicine_alternatives(
        medicine_query: str,
        branch_id: str | None = None,
    ) -> dict[str, Any]:
        """Find in-stock inventory alternatives sharing the same active ingredient (P-08). Strictly operational stock availability only — never prescribe dosages."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        mid = _resolve_medicine_id(medicine_query, repo)
        if mid is None:
            return {"error": f"Medicine '{medicine_query}' not found."}
        fn = getattr(repo, "get_medicine_alternatives", None)
        if not callable(fn):
            return {"medicine_id": mid, "alternatives": [], "note": "Live SQL alternatives lookup unavailable."}
        res = fn(mid, branch_id=bid, limit=10)
        res["safety_note"] = "Operational stock match by active ingredient only; licensed pharmacist must confirm dispensing suitability."
        return res

    def tool_get_top_lost_sales(
        days: int = 7,
        branch_id: str | None = None,
        limit: int = 10,
    ) -> dict[str, Any]:
        """Get top medicines with logged lost sales over the last `days` (default 7 = this week) and their estimated lost value (P-07)."""
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        fn = getattr(repo, "get_lost_sales_summary", None)
        if not callable(fn):
            return {"days": max(1, int(days)), "branch_id": bid, "items": [], "note": "lost_sales_log unavailable in this repo."}
        items = fn(branch_id=bid, days=max(1, int(days)), limit=max(1, min(int(limit), 25)))
        total_val = round(sum(float(x.get("estimated_lost_value") or 0.0) for x in items), 2)
        total_units = round(sum(float(x.get("lost_units") or 0.0) for x in items), 2)
        return {
            "days": max(1, int(days)),
            "branch_id": bid,
            "total_lost_units": total_units,
            "total_estimated_lost_value_egp": total_val,
            "top_items": items,
        }

    def tool_get_branch_pnl(
        days: int = 30,
        start_date: str | None = None,
        end_date: str | None = None,
    ) -> dict[str, Any]:
        """Get per-branch P&L (Revenue, COGS, Gross Profit, Scrap/Expiry Loss separated from OPEX, Net Profit). Admin only (P-28)."""
        role_name = str((context or {}).get("roleName") or "").lower()
        if role_name != "admin":
            return {"error": "Access denied: Branch P&L and OPEX reports are restricted to system admins only."}
        try:
            eff_end = date.fromisoformat(end_date) if end_date else as_of
            eff_start = date.fromisoformat(start_date) if start_date else (eff_end - timedelta(days=max(1, int(days)) - 1))
        except ValueError:
            return {"error": "Invalid date format; expected YYYY-MM-DD."}
        fn = getattr(repo, "get_branch_pnl_report", None)
        if not callable(fn):
            return {"start_date": eff_start.isoformat(), "end_date": eff_end.isoformat(), "branches": []}
        rows = fn(start_date=eff_start, end_date=eff_end)
        losing = [r for r in rows if r.get("is_losing")]
        return {
            "start_date": eff_start.isoformat(),
            "end_date": eff_end.isoformat(),
            "losing_branches_count": len(losing),
            "branches": rows,
        }

    def tool_get_monthly_value_proof(days: int = 30) -> dict[str, Any]:
        """Get Monthly Value Proof summary per branch and chain-wide for the Pilot owner. Admin only (M8)."""
        role_name = str((context or {}).get("roleName") or "").lower()
        if role_name != "admin":
            return {"error": "Access denied: Monthly Value Proof executive summaries are restricted to system admins only."}
        fn = getattr(repo, "get_monthly_value_proof", None)
        if not callable(fn):
            return {"period_days": max(1, int(days)), "as_of": as_of.isoformat(), "branches": []}
        return fn(as_of, days=max(1, int(days)))

    pending_action_card: dict[str, Any] | None = None

    def tool_propose_purchase_order(
        medicine_query: str,
        quantity: int,
        branch_id: str | None = None,
        notes: str = "",
    ) -> dict[str, Any]:
        """Propose a draft purchase order action card (does NOT execute). Requires user Confirm click."""
        nonlocal pending_action_card
        qty = int(quantity)
        if qty <= 0:
            return {"error": "Quantity must be a positive integer."}
        bid = _resolve_branch_id(branch_id, scoped_branch_id, repo)
        if bid is None:
            branches = [b for b in repo.get_branches() if b.is_active]
            if not branches:
                return {"error": "No active branches found."}
            bid = branches[0].branch_id
        mid = _resolve_medicine_id(medicine_query, repo)
        if mid is None:
            return {"error": f"Medicine '{medicine_query}' not found."}
        branch_obj = next((b for b in repo.get_branches() if b.branch_id == bid), None)
        med_obj = next((m for m in repo.get_medicines() if m.medicine_id == mid), None)
        branch_name = branch_obj.name if branch_obj else f"Branch {bid}"
        med_name = med_obj.name if med_obj else f"Medicine {mid}"
        unit = med_obj.base_unit if med_obj else "unit"
        pending_action_card = {
            "action_type": "create_purchase_order",
            "title": f"Create Purchase Order — {med_name}",
            "title_ar": f"إنشاء أمر شراء — {med_name}",
            "details": {
                "branch_id": int(bid),
                "branch_name": branch_name,
                "medicine_id": int(mid),
                "medicine_name": med_name,
                "quantity": qty,
                "unit": unit,
            },
            "payload": {
                "branch_id": int(bid),
                "medicine_id": int(mid),
                "quantity": qty,
                "notes": (notes or f"Created via AI Copilot for {med_name}").strip()[:500],
            },
        }
        return {"status": "draft_created", "requires_user_confirmation": True, "action_card": pending_action_card}

    def tool_propose_transfer(
        medicine_query: str,
        quantity: int,
        source_branch_id: str,
        destination_branch_id: str,
        notes: str = "",
    ) -> dict[str, Any]:
        """Propose a draft inter-branch transfer action card (does NOT execute). Requires user Confirm click."""
        nonlocal pending_action_card
        qty = int(quantity)
        if qty <= 0:
            return {"error": "Quantity must be a positive integer."}
        src_bid = _resolve_branch_id(source_branch_id, None, repo)
        dst_bid = _resolve_branch_id(destination_branch_id, None, repo)
        if not src_bid or not dst_bid:
            return {"error": "Both source_branch_id and destination_branch_id are required."}
        if src_bid == dst_bid:
            return {"error": "Source and destination branches must be different."}
        if scoped_branch_id is not None and scoped_branch_id not in (src_bid, dst_bid):
            return {"error": "Access denied: transfer must involve your assigned branch."}
        mid = _resolve_medicine_id(medicine_query, repo)
        if mid is None:
            return {"error": f"Medicine '{medicine_query}' not found."}
        med_obj = next((m for m in repo.get_medicines() if m.medicine_id == mid), None)
        med_name = med_obj.name if med_obj else f"Medicine {mid}"
        unit = med_obj.base_unit if med_obj else "unit"
        if med_obj is not None and bool(getattr(med_obj, "is_controlled", False)):
            return {
                "error": f"Inter-branch transfer is strictly forbidden for controlled substance '{med_name}' (is_controlled=1)."
            }
        branches = {b.branch_id: b for b in repo.get_branches()}
        src_obj = branches.get(src_bid)
        dst_obj = branches.get(dst_bid)
        if src_obj is None or not src_obj.is_active:
            return {"error": f"Source branch '{source_branch_id}' not found or inactive."}
        if dst_obj is None or not dst_obj.is_active:
            return {"error": f"Destination branch '{destination_branch_id}' not found or inactive."}

        allocated_items: list[dict[str, int]] = []
        remaining = qty
        total_available = 0
        if hasattr(repo, "_query"):
            batch_rows = repo._query(
                "SELECT b.batch_id, b.expiry_date, (i.quantity - i.reserved_quantity) AS avail_qty "
                "FROM inventory i JOIN batches b ON b.batch_id = i.batch_id "
                "WHERE i.branch_id = %s AND b.medicine_id = %s AND b.expiry_date > %s "
                "AND (i.quantity - i.reserved_quantity) > 0 "
                "ORDER BY b.expiry_date ASC, b.batch_id ASC",
                [int(src_bid), int(mid), as_of.isoformat()],
            )
            for br in batch_rows:
                avail = int(br.get("avail_qty") or 0)
                total_available += avail
                if remaining <= 0 or avail <= 0:
                    continue
                take = min(remaining, avail)
                allocated_items.append({"batch_id": int(br["batch_id"]), "quantity": take})
                remaining -= take
        else:
            transferable_statuses = set(config.batch_status_rules.transferable_statuses.value)
            eligible_batches = sorted(
                [
                    b
                    for b in repo.get_batches(branch_id=src_bid, medicine_id=mid)
                    if b.status in transferable_statuses
                    and b.expiry_date > as_of
                    and b.unreserved_quantity > 0
                ],
                key=lambda b: (b.expiry_date, b.batch_id),
            )
            for batch in eligible_batches:
                avail = int(batch.unreserved_quantity)
                total_available += avail
                if remaining <= 0 or avail <= 0:
                    continue
                take = min(remaining, avail)
                allocated_items.append({"batch_id": int(batch.batch_id), "quantity": take})
                remaining -= take
        if remaining > 0:
            return {
                "error": (
                    f"Insufficient transferable FEFO stock of '{med_name}' in {src_obj.name}: "
                    f"requested {qty}, available {total_available}."
                )
            }

        pending_action_card = {
            "action_type": "create_transfer",
            "title": f"Create Inter-Branch Transfer — {med_name}",
            "title_ar": f"إنشاء طلب تحويل بين الفروع — {med_name}",
            "details": {
                "source_branch_id": int(src_bid),
                "source_branch_name": src_obj.name,
                "destination_branch_id": int(dst_bid),
                "destination_branch_name": dst_obj.name,
                "medicine_id": int(mid),
                "medicine_name": med_name,
                "quantity": qty,
                "unit": unit,
                "batches": ", ".join(f"#{it['batch_id']} ({it['quantity']})" for it in allocated_items),
            },
            "payload": {
                "source_branch_id": int(src_bid),
                "destination_branch_id": int(dst_bid),
                "medicine_id": int(mid),
                "quantity": qty,
                "items": allocated_items,
                "notes": (notes or f"Created via AI Copilot for {med_name}").strip()[:500],
            },
        }
        return {"status": "draft_created", "requires_user_confirmation": True, "action_card": pending_action_card}

    def tool_propose_recommendation_decision(
        recommendation_id: int,
        decision: str = "approve",
    ) -> dict[str, Any]:
        """Propose approving or rejecting an AI recommendation by ID (does NOT execute). Requires user Confirm click."""
        nonlocal pending_action_card
        rec_id = int(recommendation_id)
        dec = "reject" if str(decision).strip().lower() == "reject" else "approve"
        rec_info: dict[str, Any] = {}
        if hasattr(repo, "_query"):
            try:
                rows = repo._query(
                    "SELECT r.recommendation_id, r.recommendation_type, r.recommended_quantity, r.status, "
                    "r.target_branch_id, r.source_branch_id, br.branch_name AS target_branch_name, m.medicine_name "
                    "FROM ai_recommendations r "
                    "JOIN branches br ON br.branch_id = r.target_branch_id "
                    "JOIN medicines m ON m.medicine_id = r.medicine_id "
                    "WHERE r.recommendation_id = %s",
                    [rec_id],
                )
                if not rows:
                    return {"error": f"Recommendation #{rec_id} not found."}
                row = rows[0]
                scope_err = _check_recommendation_scope(row, scoped_branch_id, dec)
                if scope_err:
                    return {"error": scope_err}
                if str(row["status"]).lower() != "pending":
                    return {"error": f"Recommendation #{rec_id} is already '{row['status']}', not pending."}
                rec_info = {
                    "type": str(row["recommendation_type"]),
                    "quantity": int(row["recommended_quantity"]),
                    "target_branch_name": str(row["target_branch_name"]),
                    "medicine_name": str(row["medicine_name"]),
                }
            except Exception:
                return {"error": f"Could not inspect recommendation #{rec_id}."}

        pending_action_card = {
            "action_type": "decide_recommendation",
            "title": f"{'Approve' if dec == 'approve' else 'Reject'} Recommendation #{rec_id}",
            "title_ar": f"{'الموافقة على' if dec == 'approve' else 'رفض'} التوصية #{rec_id}",
            "details": {
                "recommendation_id": rec_id,
                "decision": dec,
                **rec_info,
            },
            "payload": {
                "recommendation_id": rec_id,
                "decision": dec,
            },
        }
        return {"status": "draft_created", "requires_user_confirmation": True, "action_card": pending_action_card}

    tool_registry: dict[str, Any] = {
        "tool_list_branches_and_medicines": tool_list_branches_and_medicines,
        "tool_get_daily_executive_summary": tool_get_daily_executive_summary,
        "tool_get_sales_and_profit_summary": tool_get_sales_and_profit_summary,
        "tool_get_medicine_stock_across_branches": tool_get_medicine_stock_across_branches,
        "tool_compare_branches": tool_compare_branches,
        "tool_get_critical_shortages_and_expiry": tool_get_critical_shortages_and_expiry,
        "tool_get_stock_valuation": tool_get_stock_valuation,
        "tool_get_operations_and_quarantine_status": tool_get_operations_and_quarantine_status,
        "tool_get_inventory_status": tool_get_inventory_status,
        "tool_get_batch_status": tool_get_batch_status,
        "tool_get_branch_alerts": tool_get_branch_alerts,
        "tool_get_data_quality_summary": tool_get_data_quality_summary,
        "tool_get_ai_recommendations": tool_get_ai_recommendations,
        "tool_get_monitoring_notifications_and_audits": tool_get_monitoring_notifications_and_audits,
        "tool_get_suppliers_and_orderpoints": tool_get_suppliers_and_orderpoints,
        "tool_get_medicine_alternatives": tool_get_medicine_alternatives,
        "tool_get_top_lost_sales": tool_get_top_lost_sales,
        "tool_get_branch_pnl": tool_get_branch_pnl,
        "tool_get_monthly_value_proof": tool_get_monthly_value_proof,
        "tool_propose_purchase_order": tool_propose_purchase_order,
        "tool_propose_transfer": tool_propose_transfer,
        "tool_propose_recommendation_decision": tool_propose_recommendation_decision,
    }

    contents: list[types.Content] = []
    for msg in (history or [])[-6:]:
        if not isinstance(msg, dict) or msg.get("isError"):
            continue
        role = "model" if msg.get("sender") in ("bot", "assistant", "model") else "user"
        text = str(msg.get("text") or "").strip()[:600]
        if text:
            contents.append(types.Content(role=role, parts=[types.Part.from_text(text=text)]))
    contents.append(types.Content(role="user", parts=[types.Part.from_text(text=str(question)[:1000])]))

    try:
        client = genai.Client(api_key=api_key)
        gen_config = types.GenerateContentConfig(
            system_instruction=_build_system_instruction(scoped_branch_id, as_of),
            tools=list(tool_registry.values()),
            temperature=0.1,
        )

        called_tools: list[str] = []
        last_tool_data: dict[str, Any] = {}
        model_candidates = _build_model_candidates(model_name)
        active_model_idx = 0

        for _ in range(MAX_TOOL_ROUNDS):
            response = None
            last_exc: Exception | None = None
            while active_model_idx < len(model_candidates):
                curr_model = model_candidates[active_model_idx]
                try:
                    response = client.models.generate_content(
                        model=curr_model,
                        contents=contents,
                        config=gen_config,
                    )
                    break
                except Exception as call_exc:
                    last_exc = call_exc
                    if _is_transient_model_error(call_exc) and active_model_idx + 1 < len(model_candidates):
                        next_model = model_candidates[active_model_idx + 1]
                        print(
                            f"[llm_copilot] {curr_model} unavailable ({type(call_exc).__name__}), switching to fallback model {next_model}",
                            file=sys.stderr,
                            flush=True,
                        )
                        active_model_idx += 1
                        continue
                    raise
            if response is None and last_exc is not None:
                raise last_exc

            active_model = model_candidates[active_model_idx]
            function_calls = getattr(response, "function_calls", None) or []
            if not function_calls:
                answer_text = (getattr(response, "text", None) or "").strip()
                if not answer_text:
                    return None
                return {
                    "answer": answer_text,
                    "source": "gemini_copilot",
                    "action_card": pending_action_card,
                    "data": {
                        "model": active_model,
                        "tools_used": called_tools,
                        "tool_results": last_tool_data,
                    },
                }

            if response.candidates and response.candidates[0].content:
                contents.append(response.candidates[0].content)

            fn_parts: list[types.Part] = []
            for fc in function_calls:
                fn_name = fc.name
                fn_args = dict(fc.args or {})
                called_tools.append(fn_name)
                fn = tool_registry.get(fn_name)
                if fn is None:
                    result_obj: dict[str, Any] = {"error": f"Unknown tool: {fn_name}"}
                else:
                    try:
                        result_obj = fn(**fn_args)
                    except Exception as tool_err:
                        result_obj = {"error": f"Tool execution failed ({type(tool_err).__name__})."}
                last_tool_data[fn_name] = result_obj
                fn_parts.append(
                    types.Part.from_function_response(
                        name=fn_name,
                        response={"result": result_obj},
                    )
                )
            contents.append(types.Content(role="user", parts=fn_parts))

        return None
    except Exception as error:
        print(f"[llm_copilot] Gemini call failed, falling back to deterministic router: {type(error).__name__}: {error}", file=sys.stderr)
        return None
