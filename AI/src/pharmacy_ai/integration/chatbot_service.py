"""HTTP service for the backend's `AI_CHATBOT_URL` hook (Agent 3 chatbot, strictly read-only, no LLM).

Contract (see backend/src/features/chatbot/chatbot.service.js):
    POST /   {"question": str, "context": {"userId", "roleName", "branchId"}}   ->   {"answer": str, "data": {...}}
Header `X-Agent-Api-Key` is checked against AI_AGENT_API_KEY when that variable is set.

Supports rich Arabic (including Egyptian colloquial) and English queries over live MySQL inventory,
batches, expiry dates, low-stock items, surplus, recommendations, sales, transfers, and purchases.

Questions are routed to the deterministic read-only tools by keyword (English + Arabic). Branch scoping comes from
`context.branchId`; admins (branchId null) may name a branch in the question ("branch 2").

"""
from __future__ import annotations

import hmac
import json

import re
from datetime import date, timedelta

import os
import re
from datetime import date

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from typing import Any, Callable

from pharmacy_ai.chatbot import get_batch_status, get_branch_alerts, get_data_quality_summary, get_inventory_status
from pharmacy_ai.config import PolicyConfig, load_policy_config
from pharmacy_ai.data_access.repository import InventoryReadRepository
from pharmacy_ai.integration.audit_runner import run_audit_pipeline


_ALERT_WORDS = (
    "alert", "تنبيه", "تنبيهات", "تحذير", "low stock", "shortage", "نقص", "نواقص", "قليل", "قليلة",
    "expir", "منتهي", "منتهية", "انتهاء", "تنتهي", "صلاحية", "تاريخ", "تواريخ", "قرب", "قربت",
    "surplus", "فائض", "dead", "راكد",
)
_RECOMMENDATION_WORDS = ("recommend", "توصي", "توصية", "توصيات", "اقتراح", "اقتراحات")
_LOW_STOCK_WORDS = (
    "low", "shortage", "out of stock", "running out", "deficit", "scarce",
    "نقص", "نواقص", "ناقص", "ناقصة", "قليل", "قليلة", "عجز", "خلص", "خلصت", "قرب يخلص",
)
_EXPIRY_WORDS = (
    "expir", "soon", "صلاحية", "صلاحيته", "منتهي", "منتهية", "انتهاء", "تنتهي", "هتنتهي",
    "قرب", "قربت", "تاريخ", "تواريخ",
)
_SURPLUS_WORDS = ("surplus", "excess", "extra", "فائض", "زيادة")
_SALES_WORDS = ("sale", "sales", "sold", "revenue", "top selling", "مبيعات", "مباع", "اتبع", "الاكثر مبيعا", "الأكثر مبيعاً", "ايراد", "إيراد")
_TRANSFER_WORDS = ("transfer", "transfers", "تحويل", "تحويلات", "نقل")
_PURCHASE_WORDS = ("purchase", "purchases", "supplier", "شراء", "مشتريات", "شرا")
_LIST_MEDS_WORDS = ("all medicine", "list medicine", "what medicine", "catalog", "كل الادوية", "كل الأدوية", "الأدوية الموجودة", "الادوية الموجودة", "قائمة الأدوية", "قائمة الادوية", "الأدوية", "الادوية")
_BATCH_WORDS = ("batch", "batches", "دفعة", "دفعات", "تشغيلة", "تشغيلات", "باتش", "باتشات")
_QUALITY_WORDS = ("data quality", "جودة البيانات", "quality", "جودة")
_STATUS_WORDS = ("stock", "inventory", "status", "demand", "how much", "how many", "qty", "quantity", "مخزون", "رصيد", "كمية", "كميته", "كام", "متوفر", "موجود", "طلب", "عجز", "deficit")

_MED_STOPWORDS = {
    "tablets", "tablet", "capsules", "capsule", "cap", "tab", "syrup", "ampoules", "ampoule",
    "cream", "gel", "drops", "spray", "inhaler", "suspension", "sachets", "vial", "injection",
    "solostar", "extra", "silver", "plus", "mg", "ml", "mcg", "1g", "500mg", "400mg", "20mg",
    "5mg", "75mg", "10mg", "180mg", "50mg", "100mg", "250mg", "1000mg",
}

_AR_TO_EN_MED_ALIASES = {
    "بنادول": "panadol",
    "بانادول": "panadol",
    "اوجمنتين": "augmentin",
    "أوجمنتين": "augmentin",
    "اوقمنتين": "augmentin",
    "بروفين": "brufen",
    "فولتارين": "voltaren",
    "كونكور": "concor",
    "بلافكس": "plavix",
    "بلافيكس": "plavix",
    "ليبيتور": "lipitor",
    "ليبتور": "lipitor",
    "سيبروفار": "ciprofar",
    "انتينال": "antinal",
    "لانتوس": "lantus",
    "تلفاست": "telfast",
    "تيلفاست": "telfast",
    "موتيليوم": "motilium",
    "موتيليم": "motilium",
    "جانوميت": "janumet",
    "سنتروم": "centrum",
    "تريتاس": "tritace",
    "ترامادول": "tramadol",
    "انسولين": "insulin",
    "أنسولين": "insulin",
    "اموكسيسيلين": "amoxicillin",
    "أموكسيسيلين": "amoxicillin",
    "ازيثرومايسين": "azithromycin",
    "أزيثرومايسين": "azithromycin",
    "زيثروماكس": "zithromax",
    "نيكسيوم": "nexium",
    "جلوكوفاج": "glucophage",
    "كتافلام": "cataflam",
    "كومتركس": "comtrex",
    "كونجستال": "congestal",
}

_ALERT_LABELS_AR = {
    "LOW_STOCK": "نقص مخزون",
    "CRITICAL_LOW_STOCK": "نقص حرج",
    "NEAR_EXPIRY": "قرب انتهاء الصلاحية",
    "EXPIRED_STOCK": "منتهي الصلاحية",
    "SURPLUS": "فائض مخزون",
    "DEAD_STOCK": "مخزون راكد",
    "DATA_QUALITY": "ملاحظة جودة بيانات",
}

_SEVERITY_LABELS_AR = {
    "CRITICAL": "حرج",
    "WARNING": "تحذير",
    "INFO": "معلومة",
}


def _is_arabic(question: str, context: dict[str, Any] | None = None) -> bool:
    if re.search(r"[\u0600-\u06FF]", question):
        return True
    if re.search(r"[a-zA-Z]", question):
        return False
    if context and str(context.get("language", "")).lower().startswith("ar"):
        return True
    return False


def _find_branch(question: str, context_branch: Any, repo: InventoryReadRepository) -> str | None:
    if context_branch not in (None, "", "all"):
        return str(context_branch)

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

        for tok in re.split(r"[\s\-–]+", branch.name.lower()):
            if len(tok) >= 4 and tok not in ("branch", "main", "city") and tok in lowered:
                return branch.branch_id
    return None


def _normalize_question_for_med(question: str) -> str:
    lowered = question.lower()
    for ar, en in _AR_TO_EN_MED_ALIASES.items():
        if ar in lowered:
            lowered = f"{lowered} {en}"
    return lowered


def _find_medicine(question: str, repo: InventoryReadRepository):
    lowered = _normalize_question_for_med(question)
    medicines = sorted(repo.get_medicines(), key=lambda m: -len(m.name))
    # 1. Exact full-name or code match
    for med in medicines:
        if med.name.lower() in lowered or (med.code and med.code.lower() in lowered):
            return med
    # 2. Numeric ID match
    match = re.search(r"(?:medicine|drug|دواء|صنف)\s*#?\s*(\d+)", question, re.IGNORECASE)
    if match:
        found = next((m for m in medicines if m.medicine_id == match.group(1)), None)
        if found:
            return found
    # 3. Distinctive token match (e.g. "Panadol", "Augmentin", "Brufen", "Concor")
    q_tokens = set(re.findall(r"[a-z0-9]{3,}", lowered))
    for med in medicines:
        med_tokens = [
            t for t in re.findall(r"[a-z0-9]{3,}", med.name.lower())
            if t not in _MED_STOPWORDS and not re.fullmatch(r"\d+(?:mg|ml|g|mcg)?", t)
        ]
        if any(tok in q_tokens for tok in med_tokens):
            return med
    return None


def _sql_query(repo: InventoryReadRepository, sql: str, params: list[Any]) -> list[dict[str, Any]]:
    if not hasattr(repo, "_query"):
        return []
    try:
        return repo._query(sql, params)
    except Exception:
        return []


def answer_question(question: str, context: dict[str, Any] | None, repo: InventoryReadRepository,
                    config: PolicyConfig, as_of: date) -> dict[str, Any]:
    """Pure function: read-only answer for one question (Arabic + English)."""
    question = (question or "").strip()
    context = context or {}
    is_ar = _is_arabic(question, context)
    if not question:
        msg = (
            "من فضلك اكتب سؤالك عن أي دواء، الكميات، النواقص، تواريخ الصلاحية، التوصيات، أو المبيعات."
            if is_ar else
            "Please ask a question about any medicine, quantities, low stock, expiring batches, recommendations, or sales."
        )
        return {"answer": msg, "data": {}}

    lowered = question.lower()
    branch_id = _find_branch(question, context.get("branchId"), repo)
    medicine = _find_medicine(question, repo)
    med_names = {m.medicine_id: m.name for m in repo.get_medicines()}
    branch_names = {str(b.branch_id): b.name for b in repo.get_branches()}
    branch_label = (
        branch_names.get(str(branch_id), f"Branch {branch_id}")
        if branch_id is not None
        else ("كل الفروع" if is_ar else "All Branches")
    )

    # 1. Data quality summary
    if any(w in lowered for w in _QUALITY_WORDS):
        summary = get_data_quality_summary(repo, as_of)
        if is_ar:
            msg = (
                f"ملخص جودة البيانات:\n"
                f"• إجمالي الملاحظات المكتشفة: {summary.total_issues if hasattr(summary, 'total_issues') else 0}\n"
                f"• الحالة: تم فحص قاعدة البيانات بنجاح."
            )
        else:
            msg = "Read-only data quality summary attached."
        return {"answer": msg, "data": summary.model_dump(mode="json")}

    # 2. Specific medicine query (by name / Arabic alias / ID) — works for single branch OR all branches!
    if medicine is not None:
        branch_filter = "AND i.branch_id = %s" if branch_id is not None else ""
        params: list[Any] = [int(medicine.medicine_id)]
        if branch_id is not None:
            params.append(int(branch_id))

        rows = _sql_query(
            repo,
            f"""
            SELECT br.branch_name, b.batch_number, b.expiry_date, i.quantity, m.minimum_stock
            FROM inventory i
            JOIN batches b ON b.batch_id = i.batch_id
            JOIN medicines m ON m.medicine_id = b.medicine_id
            JOIN branches br ON br.branch_id = i.branch_id
            WHERE b.medicine_id = %s {branch_filter}
            ORDER BY b.expiry_date ASC
            """,
            params,
        )
        if rows:
            total_qty = sum(float(r["quantity"] or 0) for r in rows)
            reorder = float(rows[0]["minimum_stock"] or 20)
            if is_ar:
                lines = [
                    f"• {r['branch_name']} | تشغيلة {r['batch_number']}: {float(r['quantity']):g} وحدة (انتهاء: {r['expiry_date']})"
                    for r in rows[:10]
                ]
                status_note = "⚠️ أقل من الحد الأدنى" if total_qty <= reorder else "✅ متوفر بمخزون آمن"
                answer = (
                    f"{medicine.name} — {branch_label}:\n"
                    f"• إجمالي الكمية المتاحة: {total_qty:g} وحدة ({status_note} | الحد الأدنى: {reorder:g})\n\n"
                    f"التشغيلات:\n" + "\n".join(lines)
                )
            else:
                lines = [
                    f"• {r['branch_name']} | Batch {r['batch_number']}: {float(r['quantity']):g} units (exp: {r['expiry_date']})"
                    for r in rows[:10]
                ]
                status_note = "⚠️ Below minimum stock" if total_qty <= reorder else "✅ Healthy stock"
                answer = (
                    f"{medicine.name} — {branch_label}:\n"
                    f"• Total on hand: {total_qty:g} units ({status_note} | Min: {reorder:g})\n\n"
                    f"Batches:\n" + "\n".join(lines)
                )
            return {"answer": answer, "data": {"medicine": medicine.name, "total_qty": total_qty, "batches": rows[:20]}}

        if branch_id is not None:
            result = get_inventory_status(repo, config, branch_id, medicine.medicine_id, as_of)
            s = result.stock
            if is_ar:
                answer = f"{medicine.name} — {branch_label}:\n• الرصيد المتاح: {s.base_available_stock:g} وحدة"
            else:
                answer = f"{medicine.name} — {branch_label}:\n• On hand: {s.base_available_stock:g} units"
            return {"answer": answer, "data": result.model_dump(mode="json")}

    # 3. Pending AI Recommendations
    if any(w in lowered for w in _RECOMMENDATION_WORDS):
        branch_filter = "AND r.target_branch_id = %s" if branch_id is not None else ""
        params = [int(branch_id)] if branch_id is not None else []
        recs = _sql_query(
            repo,
            f"""
            SELECT r.recommendation_id, r.recommendation_type, r.recommended_quantity,
                   m.medicine_name, br.branch_name
            FROM ai_recommendations r
            JOIN medicines m ON m.medicine_id = r.medicine_id
            JOIN branches br ON br.branch_id = r.target_branch_id
            WHERE UPPER(r.status) = 'PENDING' {branch_filter}
            ORDER BY r.created_at DESC
            LIMIT 12
            """,
            params,
        )
        if is_ar:
            lines = [
                f"• {r['medicine_name']} ({r['branch_name']}) — {r['recommendation_type'].replace('_', ' ')} (الكمية: {r['recommended_quantity']})"
                for r in recs
            ] or ["• لا توجد توصيات معلقة حالياً."]
            return {"answer": f"{branch_label} — التوصيات المعلقة ({len(recs)}):\n" + "\n".join(lines), "data": {"recommendations": recs}}
        lines = [
            f"• {r['medicine_name']} ({r['branch_name']}) — {r['recommendation_type'].replace('_', ' ').title()} (Qty: {r['recommended_quantity']})"
            for r in recs
        ] or ["• No pending recommendations right now."]
        return {"answer": f"{branch_label} — Pending Recommendations ({len(recs)}):\n" + "\n".join(lines), "data": {"recommendations": recs}}

    # 4. Low-Stock / Shortages (direct SQL + alerts)
    if any(w in lowered for w in _LOW_STOCK_WORDS):
        branch_filter = "WHERE i.branch_id = %s" if branch_id is not None else ""
        params = [int(branch_id)] if branch_id is not None else []
        low_rows = _sql_query(
            repo,
            f"""
            SELECT m.medicine_name, br.branch_name, SUM(i.quantity) AS total_qty, m.minimum_stock
            FROM inventory i
            JOIN batches b ON b.batch_id = i.batch_id
            JOIN medicines m ON m.medicine_id = b.medicine_id
            JOIN branches br ON br.branch_id = i.branch_id
            {branch_filter}
            GROUP BY m.medicine_id, m.medicine_name, br.branch_id, br.branch_name, m.minimum_stock
            HAVING total_qty <= m.minimum_stock
            ORDER BY total_qty ASC
            LIMIT 15
            """,
            params,
        )
        if is_ar:
            lines = [
                f"• {r['medicine_name']} ({r['branch_name']}): المتاح {float(r['total_qty']):g} (الحد الأدنى {float(r['minimum_stock']):g})"
                for r in low_rows
            ] or ["• لا توجد أدوية ناقصة أو قليلة الكمية حالياً."]
            return {"answer": f"{branch_label} — الأدوية الناقصة / القليلة ({len(low_rows)}):\n" + "\n".join(lines), "data": {"low_stock": low_rows}}
        lines = [
            f"• {r['medicine_name']} ({r['branch_name']}): {float(r['total_qty']):g} left (min {float(r['minimum_stock']):g})"
            for r in low_rows
        ] or ["• No low-stock medicines found."]
        return {"answer": f"{branch_label} — Low Stock Medicines ({len(low_rows)}):\n" + "\n".join(lines), "data": {"low_stock": low_rows}}

    # 5. Expiring Soon & Expired Batches (within 90 days)
    if any(w in lowered for w in _EXPIRY_WORDS):
        cutoff = (as_of + timedelta(days=90)).isoformat()
        branch_filter = "AND i.branch_id = %s" if branch_id is not None else ""
        params: list[Any] = [cutoff]
        if branch_id is not None:
            params.append(int(branch_id))
        exp_rows = _sql_query(
            repo,
            f"""
            SELECT m.medicine_name, br.branch_name, b.batch_number, b.expiry_date, i.quantity
            FROM inventory i
            JOIN batches b ON b.batch_id = i.batch_id
            JOIN medicines m ON m.medicine_id = b.medicine_id
            JOIN branches br ON br.branch_id = i.branch_id
            WHERE i.quantity > 0 AND b.expiry_date <= %s {branch_filter}
            ORDER BY b.expiry_date ASC
            LIMIT 15
            """,
            params,
        )
        if is_ar:
            lines = []
            for r in exp_rows:
                exp_d = r["expiry_date"]
                tag = "منتهي الصلاحية ❌" if str(exp_d) < as_of.isoformat() else "قرب الانتهاء ⚠️"
                lines.append(f"• {r['medicine_name']} ({r['branch_name']}) | تشغيلة {r['batch_number']} | {float(r['quantity']):g} وحدة | {exp_d} ({tag})")
            if not lines:
                lines = ["• لا توجد تشغيلات منتهية أو قريبة من الانتهاء خلال 90 يوماً."]
            return {"answer": f"{branch_label} — التشغيلات المنتهية والقريبة من الانتهاء ({len(exp_rows)}):\n" + "\n".join(lines), "data": {"expiring": exp_rows}}
        lines = []
        for r in exp_rows:
            exp_d = r["expiry_date"]
            tag = "EXPIRED ❌" if str(exp_d) < as_of.isoformat() else "EXPIRING SOON ⚠️"
            lines.append(f"• {r['medicine_name']} ({r['branch_name']}) | Batch {r['batch_number']} | {float(r['quantity']):g} units | {exp_d} ({tag})")
        if not lines:
            lines = ["• No expired or expiring batches within 90 days."]
        return {"answer": f"{branch_label} — Expiring & Expired Batches ({len(exp_rows)}):\n" + "\n".join(lines), "data": {"expiring": exp_rows}}

    # 6. Sales Summary (30 days)
    if any(w in lowered for w in _SALES_WORDS):
        branch_filter = "AND s.branch_id = %s" if branch_id is not None else ""
        params = [int(branch_id)] if branch_id is not None else []
        sales_rows = _sql_query(
            repo,
            f"""
            SELECT m.medicine_name, SUM(si.quantity) AS units_sold, SUM(si.line_total) AS revenue
            FROM sale_items si
            JOIN sales s ON s.sale_id = si.sale_id
            JOIN batches b ON b.batch_id = si.batch_id
            JOIN medicines m ON m.medicine_id = b.medicine_id
            WHERE s.sold_at >= DATE_SUB(NOW(), INTERVAL 30 DAY) {branch_filter}
            GROUP BY m.medicine_id, m.medicine_name
            ORDER BY revenue DESC
            LIMIT 10
            """,
            params,
        )
        total_rev = sum(float(r["revenue"] or 0) for r in sales_rows)
        if is_ar:
            lines = [f"• {r['medicine_name']}: {int(r['units_sold'])} وحدة (EGP {float(r['revenue']):,.0f})" for r in sales_rows] or ["• لا توجد مبيعات مسجلة خلال آخر 30 يوماً."]
            return {"answer": f"{branch_label} — ملخص المبيعات (آخر 30 يوماً | EGP {total_rev:,.0f}):\n" + "\n".join(lines), "data": {"sales": sales_rows}}
        lines = [f"• {r['medicine_name']}: {int(r['units_sold'])} units (EGP {float(r['revenue']):,.0f})" for r in sales_rows] or ["• No sales recorded in the last 30 days."]
        return {"answer": f"{branch_label} — 30-Day Sales (EGP {total_rev:,.0f}):\n" + "\n".join(lines), "data": {"sales": sales_rows}}

    # 7. Transfers
    if any(w in lowered for w in _TRANSFER_WORDS):
        branch_filter = "WHERE (t.from_branch_id = %s OR t.to_branch_id = %s)" if branch_id is not None else ""
        params = [int(branch_id), int(branch_id)] if branch_id is not None else []
        tr_rows = _sql_query(
            repo,
            f"""
            SELECT t.transfer_id, t.status, fb.branch_name AS from_branch, tb.branch_name AS to_branch
            FROM transfers t
            JOIN branches fb ON fb.branch_id = t.from_branch_id
            JOIN branches tb ON tb.branch_id = t.to_branch_id
            {branch_filter}
            ORDER BY t.created_at DESC
            LIMIT 10
            """,
            params,
        )
        if is_ar:
            lines = [f"• تحويل #{r['transfer_id']}: من {r['from_branch']} إلى {r['to_branch']} ({r['status']})" for r in tr_rows] or ["• لا توجد تحويلات مسجلة."]
            return {"answer": f"{branch_label} — التحويلات ({len(tr_rows)}):\n" + "\n".join(lines), "data": {"transfers": tr_rows}}
        lines = [f"• Transfer #{r['transfer_id']}: {r['from_branch']} → {r['to_branch']} ({r['status']})" for r in tr_rows] or ["• No transfers found."]
        return {"answer": f"{branch_label} — Transfers ({len(tr_rows)}):\n" + "\n".join(lines), "data": {"transfers": tr_rows}}

    # 8. Purchases
    if any(w in lowered for w in _PURCHASE_WORDS):
        branch_filter = "WHERE p.branch_id = %s" if branch_id is not None else ""
        params = [int(branch_id)] if branch_id is not None else []
        po_rows = _sql_query(
            repo,
            f"""
            SELECT p.purchase_id, p.status, p.total_amount, br.branch_name
            FROM purchases p
            JOIN branches br ON br.branch_id = p.branch_id
            {branch_filter}
            ORDER BY p.created_at DESC
            LIMIT 10
            """,
            params,
        )
        if is_ar:
            lines = [f"• أمر شراء #{r['purchase_id']} ({r['branch_name']}): EGP {float(r['total_amount'] or 0):,.0f} ({r['status']})" for r in po_rows] or ["• لا توجد أوامر شراء."]
            return {"answer": f"{branch_label} — المشتريات ({len(po_rows)}):\n" + "\n".join(lines), "data": {"purchases": po_rows}}
        lines = [f"• PO #{r['purchase_id']} ({r['branch_name']}): EGP {float(r['total_amount'] or 0):,.0f} ({r['status']})" for r in po_rows] or ["• No purchase orders found."]
        return {"answer": f"{branch_label} — Purchases ({len(po_rows)}):\n" + "\n".join(lines), "data": {"purchases": po_rows}}

    # 9. List available medicines / stock overview
    if any(w in lowered for w in _LIST_MEDS_WORDS):
        branch_filter = "WHERE i.branch_id = %s" if branch_id is not None else ""
        params = [int(branch_id)] if branch_id is not None else []
        med_rows = _sql_query(
            repo,
            f"""
            SELECT m.medicine_name, SUM(i.quantity) AS total_qty
            FROM inventory i
            JOIN batches b ON b.batch_id = i.batch_id
            JOIN medicines m ON m.medicine_id = b.medicine_id
            {branch_filter}
            GROUP BY m.medicine_id, m.medicine_name
            ORDER BY total_qty DESC
            LIMIT 15
            """,
            params,
        )
        if is_ar:
            lines = [f"• {r['medicine_name']}: {float(r['total_qty']):g} وحدة" for r in med_rows] or ["• لا توجد أدوية مسجلة."]
            return {"answer": f"{branch_label} — قائمة الأدوية المتاحة:\n" + "\n".join(lines), "data": {"medicines": med_rows}}
        lines = [f"• {r['medicine_name']}: {float(r['total_qty']):g} units" for r in med_rows] or ["• No medicines found."]
        return {"answer": f"{branch_label} — Medicines in Stock:\n" + "\n".join(lines), "data": {"medicines": med_rows}}

    # 10. Surplus & general branch alerts fallback
    target_branch = branch_id or (repo.get_branches()[0].branch_id if repo.get_branches() else "1")
    target_label = branch_names.get(str(target_branch), f"Branch {target_branch}")
    result = get_branch_alerts(repo, config, target_branch, as_of, None)

    if any(w in lowered for w in _SURPLUS_WORDS):
        filtered = [a for a in result.alerts if a.alert_type.value == "SURPLUS"]
        if is_ar:
            lines = [f"• {med_names.get(a.medicine_id, f'دواء #{a.medicine_id}')} — فائض متاح للتحويل" for a in filtered[:10]] or ["• لا يوجد فائض متاح حالياً."]
            return {"answer": f"{target_label} — الفائض المتاح ({len(filtered)}):\n" + "\n".join(lines), "data": {"alerts": [a.model_dump(mode="json") for a in filtered[:50]]}}
        lines = [f"• {med_names.get(a.medicine_id, f'Medicine #{a.medicine_id}')} — Surplus eligible for transfer" for a in filtered[:10]] or ["• No surplus stock in this branch."]
        return {"answer": f"{target_label} — Surplus Stock ({len(filtered)}):\n" + "\n".join(lines), "data": {"alerts": [a.model_dump(mode="json") for a in filtered[:50]]}}

    by_type: dict[str, int] = {}
    for alert in result.alerts:
        by_type[alert.alert_type.value] = by_type.get(alert.alert_type.value, 0) + 1

    if is_ar:
        summary_lines = [
            f"• {_ALERT_LABELS_AR.get(k, k)}: {v}"
            for k, v in sorted(by_type.items())
        ] or ["• لا توجد تنبيهات حالياً."]
        top_lines = [
            f"• {med_names.get(a.medicine_id, f'دواء #{a.medicine_id}')}: {_ALERT_LABELS_AR.get(a.alert_type.value, a.alert_type.value)} ({_SEVERITY_LABELS_AR.get(a.severity.value, a.severity.value)})"
            for a in result.alerts[:5]
        ]
        answer = f"{target_label} — ملخص المخزون والتنبيهات:\n" + "\n".join(summary_lines)
        if top_lines:
            answer += "\n\nأبرز الحالات:\n" + "\n".join(top_lines)
    else:
        summary_lines = [f"• {k.replace('_', ' ').title()}: {v}" for k, v in sorted(by_type.items())] or ["• No alerts"]
        top_lines = [
            f"• {med_names.get(a.medicine_id, f'Medicine #{a.medicine_id}')} — {a.alert_type.value.replace('_', ' ').title()} ({a.severity.value})"
            for a in result.alerts[:5]
        ]
        answer = f"{target_label} — Inventory Summary:\n" + "\n".join(summary_lines)
        if top_lines:
            answer += "\n\nTop Alerts:\n" + "\n".join(top_lines)

    return {
        "answer": answer,
        "data": {"counts": by_type, "alerts": [a.model_dump(mode="json") for a in result.alerts[:50]]},
    }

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
            raw = json.dumps(body, default=str).encode("utf-8")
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
            route = self.path.split("?", 1)[0].rstrip("/")
            repo, close = repo_factory()
            try:
                if route == "/audit/run":
                    result = run_audit_pipeline(
                        repo,
                        audit_id=str(payload.get("audit_id") or "AUTO-HTTP"),
                        trace_id=str(payload.get("trace_id") or "TRC-HTTP"),
                        scope=str(payload.get("scope") or "FULL_INVENTORY"),
                        branch_ids=payload.get("branch_ids") or "",
                        db_user=os.getenv("DB_USER", "ai_agents_ro"),
                        config=config,
                    )
                    self._send(200, result)
                elif route == "/simulation/run":
                    import importlib.util
                    from pathlib import Path

                    sim_path = Path(__file__).resolve().parents[3] / "run_simulation_cli.py"
                    spec = importlib.util.spec_from_file_location("run_simulation_cli", sim_path)
                    mod = importlib.util.module_from_spec(spec)
                    assert spec and spec.loader
                    spec.loader.exec_module(mod)
                    backend_user = payload.get("backend_db_user")
                    self._send(200, mod.run_simulation_suite(backend_db_user=str(backend_user) if backend_user else None))
                else:
                    self._send(200, answer_question(str(payload.get("question", "")), payload.get("context"), repo, config, date.today()))
            except Exception as error:  # the backend falls back to its built-in assistant on non-2xx
                self._send(500, {"error": type(error).__name__})
            finally:
                close()

        def log_message(self, *args: Any) -> None:
            return

    return ThreadingHTTPServer((host, port), Handler)
