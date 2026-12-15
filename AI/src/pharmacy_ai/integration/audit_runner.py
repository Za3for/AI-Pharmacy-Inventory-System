"""Shared read-only 3-Agent AI Inventory Audit runner (used by both CLI and HTTP `/audit/run`)."""
from __future__ import annotations

import time
from datetime import date, datetime, timedelta, timezone
from typing import Any

from pharmacy_ai.agents import generate_monitoring_alerts
from pharmacy_ai.algorithms import (
    calculate_all_demand_metrics,
    calculate_all_surplus_deficit,
)
from pharmacy_ai.config import PolicyConfig, load_effective_policy_config, load_policy_config
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository
from pharmacy_ai.pipeline import run_inventory_pipeline_batch


def run_audit_pipeline(
    repo: SqlInventoryRepository,
    *,
    audit_id: str,
    trace_id: str,
    scope: str = "FULL_INVENTORY",
    branch_ids: str | list[str | int] = "",
    db_user: str = "ai_agents_ro",
    config: PolicyConfig | None = None,
) -> dict[str, Any]:
    t_start = time.perf_counter()
    config = load_effective_policy_config(repo, config or load_policy_config())
    as_of = date.today()

    if isinstance(branch_ids, list):
        selected_branches = {str(b).strip() for b in branch_ids if str(b).strip()}
    else:
        selected_branches = {b.strip() for b in str(branch_ids or "").split(",") if b.strip()}

    branches = repo.get_branches()
    medicines = repo.get_medicines()
    batches = repo.get_batches()

    branch_names = {str(b.branch_id): b.name for b in branches}
    med_names = {str(m.medicine_id): m.name for m in medicines}

    target_branch_ids = (
        [str(b.branch_id) for b in branches if str(b.branch_id) in selected_branches]
        if selected_branches
        else [str(b.branch_id) for b in branches]
    )
    target_branch_set = set(target_branch_ids)

    n2 = calculate_all_demand_metrics(repo, config, as_of)
    n3 = calculate_all_surplus_deficit(n2, repo, config, as_of)
    all_alerts = generate_monitoring_alerts(n2, n3, batches, config, as_of)
    all_pipelines = run_inventory_pipeline_batch(n2, n3, repo, config, as_of)

    scope_map = {
        "STOCK_SHORTAGE": {"LOW_STOCK", "CRITICAL_LOW_STOCK", "SHORTAGE", "STOCKOUT"},
        "SURPLUS_INVENTORY": {"SURPLUS"},
        "EXPIRATION_RISK": {"NEAR_EXPIRY", "EXPIRED_STOCK"},
        "STOCK_DISTRIBUTION": {"LOW_STOCK", "CRITICAL_LOW_STOCK", "SHORTAGE", "STOCKOUT", "SURPLUS"},
    }
    allowed_types = scope_map.get(scope)

    op_fn = getattr(repo, "get_branch_orderpoints", None)
    op_min_lookup: dict[tuple[str, str], float] = {}
    if callable(op_fn):
        try:
            for op in op_fn():
                if getattr(op, "is_active", True) and getattr(op, "min_quantity", 0) > 0:
                    op_min_lookup[(str(op.branch_id), str(op.medicine_id))] = float(op.min_quantity)
        except Exception:
            pass
    med_min_stock = {
        str(m.medicine_id): float(getattr(m, "minimum_stock", None) or 20)
        for m in medicines
    }
    try:
        for r in repo._query("SELECT medicine_id, minimum_stock FROM medicines", ()):
            if r.get("minimum_stock") is not None:
                med_min_stock[str(r["medicine_id"])] = float(r["minimum_stock"] or 20)
    except Exception:
        pass
    n3_lookup = {(str(r.branch_id), str(r.medicine_id)): r for r in n3}
    findings: list[dict[str, Any]] = []
    for idx, alert in enumerate(all_alerts):
        b_id = str(alert.branch_id)
        if b_id not in target_branch_set:
            continue
        a_type = alert.alert_type.value
        if allowed_types and a_type not in allowed_types:
            continue

        cat = "DATA_INCONSISTENCY"
        if a_type in ("LOW_STOCK", "CRITICAL_LOW_STOCK", "SHORTAGE", "STOCKOUT"):
            cat = "STOCK_SHORTAGE"
        elif a_type == "SURPLUS":
            cat = "SURPLUS_INVENTORY"
        elif a_type == "NEAR_EXPIRY":
            cat = "EXPIRATION_RISK"
        elif a_type == "EXPIRED_STOCK":
            cat = "EXPIRED_STOCK"

        n3_row = n3_lookup.get((b_id, str(alert.medicine_id)))
        curr_qty = round(float(n3_row.base_available_stock or 0)) if n3_row else 0
        min_req = round(op_min_lookup.get((b_id, str(alert.medicine_id)), med_min_stock.get(str(alert.medicine_id), 20)))
        if n3_row and n3_row.target_stock is not None and float(n3_row.target_stock) > 0:
            req_qty = max(min_req, round(float(n3_row.target_stock)))
        else:
            req_qty = min_req
        variance = round(curr_qty - req_qty)

        findings.append({
            "finding_id": f"FND-{audit_id[-6:]}-{len(findings) + 1:03d}",
            "medicine_id": int(alert.medicine_id),
            "medicine_name": med_names.get(str(alert.medicine_id), f"Medicine #{alert.medicine_id}"),
            "branch_id": int(b_id),
            "branch_name": branch_names.get(b_id, f"Branch #{b_id}"),
            "problem_category": cat,
            "current_stock": curr_qty,
            "required_stock": req_qty,
            "variance_qty": variance,
            "severity": alert.severity.value,
            "supporting_evidence": getattr(alert, "message", None) or f"{a_type.replace('_', ' ').title()} detected by Monitoring Agent",
        })

    recommendations: list[dict[str, Any]] = []
    validations: list[dict[str, Any]] = []
    rec_seq = 1
    for pipe in all_pipelines:
        dec = pipe.decision
        val = pipe.validation
        dst_id = str(dec.branch_id)
        if dst_id not in target_branch_set:
            continue

        status_str = dec.status.value.upper() if hasattr(dec.status, "value") else str(dec.status).upper()
        if status_str not in ("TRANSFER", "PURCHASE", "TRANSFER_AND_PURCHASE"):
            continue

        val_status_raw = val.status.value.upper() if hasattr(val.status, "value") else str(val.status).upper()
        is_valid = val_status_raw in ("APPROVED", "VALID", "VALIDATED", "ACCEPTED", "MANUAL_REVIEW_REQUIRED")
        val_status = "VALIDATED" if is_valid else "REJECTED"
        violations = [str(v) for v in (getattr(val, "violations", None) or [])]
        val_reason = getattr(val, "reason", None)

        priority = "HIGH" if (pipe.target.deficit or 0) >= 20 else ("MEDIUM" if (pipe.target.deficit or 0) > 0 else "LOW")
        avg_dem = getattr(pipe.demand, "average_daily_demand", None)
        safety_qty = float(getattr(pipe.target, "safety_stock", 0) or 0)
        curr_snap = float(getattr(pipe.target, "base_available_stock", 0) or 0)
        calc_expl = getattr(dec, "reason", None) or f"Target stock {pipe.target.target_stock} vs available {curr_snap} (avg daily demand {avg_dem})"

        def _append_rec(action_type: str, src_id: str | None, t_qty: float, p_qty: float) -> None:
            nonlocal rec_seq
            rec_id = f"REC-{audit_id[-6:]}-{rec_seq:03d}"
            rec_seq += 1
            recommendations.append({
                "recommendation_id": rec_id,
                "medicine_id": int(dec.medicine_id),
                "medicine_name": med_names.get(str(dec.medicine_id), f"Medicine #{dec.medicine_id}"),
                "source_branch_id": int(src_id) if src_id else None,
                "source_branch_name": branch_names.get(str(src_id), "External Supplier") if src_id else "External Supplier",
                "destination_branch_id": int(dst_id),
                "destination_branch_name": branch_names.get(dst_id, f"Branch #{dst_id}"),
                "recommendation_type": action_type,
                "proposed_transfer_qty": t_qty,
                "recommended_purchase_qty": p_qty,
                "avg_daily_demand": round(float(avg_dem), 2) if avg_dem is not None else None,
                "safety_stock_qty": safety_qty,
                "inventory_snapshot_qty": curr_snap,
                "calculation_explanation": calc_expl,
                "expected_impact": f"Restores {branch_names.get(dst_id, dst_id)} coverage toward safety target.",
                "priority": priority,
                "validation_status": val_status,
                "approval_status": "PENDING" if is_valid else "REJECTED",
            })
            validations.append({
                "recommendation_id": rec_id,
                "is_valid": is_valid,
                "validation_status": "ACCEPTED" if is_valid else "REJECTED",
                "recalculated_qty": t_qty if action_type == "TRANSFER" else p_qty,
                "source_stock_verified": is_valid,
                "safety_stock_verified": is_valid,
                "expiry_verified": is_valid,
                "rejection_reason": val_reason if not is_valid else ("; ".join(violations) if violations else None),
                "warnings": violations if is_valid else [],
            })

        t_rec = dec.transfer_recommendation
        p_rec = dec.purchase_recommendation

        if t_rec and t_rec.proposed_sources:
            by_src: dict[str, float] = {}
            for src in t_rec.proposed_sources:
                by_src[src.branch_id] = by_src.get(src.branch_id, 0.0) + float(src.quantity)
            for src_id, t_qty in by_src.items():
                if t_qty > 0:
                    _append_rec("TRANSFER", src_id, round(t_qty, 2), 0.0)
        elif status_str == "TRANSFER" and t_rec and float(t_rec.requested_quantity or 0) > 0:
            _append_rec("TRANSFER", None, float(t_rec.requested_quantity), 0.0)

        if p_rec and float(p_rec.requested_quantity or 0) > 0:
            _append_rec("PURCHASE", None, 0.0, float(p_rec.requested_quantity))

    existing_fnd_keys = {(f["branch_id"], f["medicine_id"], f["problem_category"]) for f in findings}
    existing_rec_keys = {(r["destination_branch_id"], r["medicine_id"]) for r in recommendations}
    transferable_statuses = set(config.batch_status_rules.transferable_statuses.value)
    min_arrival_days = int(config.expiry_and_transfer.min_remaining_shelf_life_on_arrival_days.value)
    default_lt = int(config.inventory_policy.default_lead_time_days.value)
    min_transfer_expiry = as_of + timedelta(days=default_lt + min_arrival_days)
    usable_by_pair: dict[tuple[str, str], float] = {}
    transfer_eligible_by_pair: dict[tuple[str, str], float] = {}
    tracked_pairs: set[tuple[str, str]] = set(op_min_lookup.keys())
    for b in batches:
        pair = (str(b.branch_id), str(b.medicine_id))
        tracked_pairs.add(pair)
        if b.status in transferable_statuses and b.expiry_date > as_of:
            usable_by_pair[pair] = usable_by_pair.get(pair, 0.0) + float(b.unreserved_quantity)
            if b.expiry_date >= min_transfer_expiry:
                transfer_eligible_by_pair[pair] = transfer_eligible_by_pair.get(pair, 0.0) + float(b.unreserved_quantity)

    stock_rows: list[dict[str, Any]] = []
    for b_id_str, m_id_str in sorted(tracked_pairs):
        if b_id_str not in branch_names or m_id_str not in med_names:
            continue
        effective_min = op_min_lookup.get((b_id_str, m_id_str), med_min_stock.get(m_id_str, 20.0))
        stock_rows.append({
            "branch_id": int(b_id_str) if b_id_str.isdigit() else b_id_str,
            "medicine_id": int(m_id_str) if m_id_str.isdigit() else m_id_str,
            "medicine_name": med_names[m_id_str],
            "branch_name": branch_names[b_id_str],
            "total_qty": round(usable_by_pair.get((b_id_str, m_id_str), 0.0), 4),
            "transfer_eligible_qty": round(transfer_eligible_by_pair.get((b_id_str, m_id_str), 0.0), 4),
            "minimum_stock": float(effective_min),
        })
    by_med_stock: dict[int, list[dict]] = {}
    remaining_excess: dict[tuple[int, int], float] = {}
    for row in stock_rows:
        m_id = int(row["medicine_id"])
        b_id = int(row["branch_id"])
        by_med_stock.setdefault(m_id, []).append(row)
        src_qty = float(row["transfer_eligible_qty"] or 0)
        src_min = float(row["minimum_stock"] or 20)
        if src_qty > src_min * 1.8:
            remaining_excess[(b_id, m_id)] = max(0.0, float(round(src_qty - src_min * 1.2)))

    extra_idx = len(recommendations) + 1
    for row in stock_rows:
        b_id = int(row["branch_id"])
        m_id = int(row["medicine_id"])
        qty = float(row["total_qty"] or 0)
        min_stock = float(row["minimum_stock"] or 20)
        if str(b_id) not in target_branch_set or qty > min_stock:
            continue

        if (not allowed_types or "LOW_STOCK" in allowed_types) and (b_id, m_id, "STOCK_SHORTAGE") not in existing_fnd_keys:
            findings.append({
                "finding_id": f"FND-{audit_id[-6:]}-{len(findings) + 1:03d}",
                "medicine_id": m_id,
                "medicine_name": row["medicine_name"],
                "branch_id": b_id,
                "branch_name": row["branch_name"],
                "problem_category": "STOCK_SHORTAGE",
                "current_stock": qty,
                "required_stock": min_stock,
                "variance_qty": round(qty - min_stock, 2),
                "severity": "CRITICAL" if qty <= min_stock * 0.4 else "WARNING",
                "supporting_evidence": f"Current stock ({qty:g}) is at or below minimum threshold ({min_stock:g}).",
            })
            existing_fnd_keys.add((b_id, m_id, "STOCK_SHORTAGE"))

        if (b_id, m_id) not in existing_rec_keys:
            needed = max(1, round(min_stock * 1.5 - qty))
            candidates = [
                c for c in by_med_stock.get(m_id, [])
                if int(c["branch_id"]) != b_id and remaining_excess.get((int(c["branch_id"]), m_id), 0.0) >= 1.0
            ]
            candidates.sort(key=lambda c: remaining_excess.get((int(c["branch_id"]), m_id), 0.0), reverse=True)
            rec_id = f"REC-{audit_id[-6:]}-{extra_idx:03d}"
            extra_idx += 1

            if candidates:
                src = candidates[0]
                src_b_id = int(src["branch_id"])
                src_qty = float(src["total_qty"] or 0)
                safe_excess = remaining_excess.get((src_b_id, m_id), 0.0)
                t_qty = float(min(needed, safe_excess))
                is_valid = t_qty >= 1
                if is_valid:
                    remaining_excess[(src_b_id, m_id)] = max(0.0, safe_excess - t_qty)
                recommendations.append({
                    "recommendation_id": rec_id,
                    "medicine_id": m_id,
                    "medicine_name": row["medicine_name"],
                    "source_branch_id": int(src["branch_id"]),
                    "source_branch_name": src["branch_name"],
                    "destination_branch_id": b_id,
                    "destination_branch_name": row["branch_name"],
                    "recommendation_type": "TRANSFER",
                    "proposed_transfer_qty": t_qty,
                    "recommended_purchase_qty": 0.0,
                    "avg_daily_demand": None,
                    "safety_stock_qty": min_stock,
                    "inventory_snapshot_qty": qty,
                    "calculation_explanation": f"Target {round(min_stock * 1.5)} units vs {qty:g} on hand; {src['branch_name']} holds {src_qty:g} units (safe transferable excess: {safe_excess:g}).",
                    "expected_impact": f"Restores {row['branch_name']} above minimum_stock ({min_stock:g}) without depleting {src['branch_name']}.",
                    "priority": "HIGH" if qty <= min_stock * 0.4 else "MEDIUM",
                    "validation_status": "VALIDATED" if is_valid else "REJECTED",
                    "approval_status": "PENDING" if is_valid else "REJECTED",
                })
                validations.append({
                    "recommendation_id": rec_id,
                    "is_valid": is_valid,
                    "validation_status": "ACCEPTED" if is_valid else "REJECTED",
                    "recalculated_qty": t_qty,
                    "source_stock_verified": is_valid,
                    "safety_stock_verified": is_valid,
                    "expiry_verified": True,
                    "rejection_reason": None if is_valid else "Insufficient safe transferable excess at source branch",
                    "warnings": [],
                })
            else:
                recommendations.append({
                    "recommendation_id": rec_id,
                    "medicine_id": m_id,
                    "medicine_name": row["medicine_name"],
                    "source_branch_id": None,
                    "source_branch_name": "External Supplier",
                    "destination_branch_id": b_id,
                    "destination_branch_name": row["branch_name"],
                    "recommendation_type": "PURCHASE",
                    "proposed_transfer_qty": 0.0,
                    "recommended_purchase_qty": float(needed),
                    "avg_daily_demand": None,
                    "safety_stock_qty": min_stock,
                    "inventory_snapshot_qty": qty,
                    "calculation_explanation": f"No branch holds safe transferable surplus; purchase {needed} units to restore {row['branch_name']} above {min_stock:g} minimum.",
                    "expected_impact": f"Replenishes {row['branch_name']} to {qty + needed:g} units.",
                    "priority": "HIGH" if qty <= min_stock * 0.4 else "MEDIUM",
                    "validation_status": "VALIDATED",
                    "approval_status": "PENDING",
                })
                validations.append({
                    "recommendation_id": rec_id,
                    "is_valid": True,
                    "validation_status": "ACCEPTED",
                    "recalculated_qty": float(needed),
                    "source_stock_verified": True,
                    "safety_stock_verified": True,
                    "expiry_verified": True,
                    "rejection_reason": None,
                    "warnings": [],
                })
            existing_rec_keys.add((b_id, m_id))

    shortage_cnt = sum(1 for f in findings if f["problem_category"] == "STOCK_SHORTAGE")
    surplus_cnt = sum(1 for f in findings if f["problem_category"] == "SURPLUS_INVENTORY")
    expiry_cnt = sum(1 for f in findings if f["problem_category"] in ("EXPIRATION_RISK", "EXPIRED_STOCK"))
    transfer_cnt = sum(1 for r in recommendations if r["recommendation_type"] == "TRANSFER" and r["validation_status"] == "VALIDATED")
    purchase_cnt = sum(1 for r in recommendations if r["recommendation_type"] == "PURCHASE" and r["validation_status"] == "VALIDATED")
    validated_cnt = sum(1 for r in recommendations if r["validation_status"] == "VALIDATED")
    rejected_cnt = sum(1 for r in recommendations if r["validation_status"] == "REJECTED")

    affected_branches = sorted({f["branch_name"] for f in findings if f["severity"] == "CRITICAL"})
    surplus_branches = sorted({f["branch_name"] for f in findings if f["problem_category"] == "SURPLUS_INVENTORY"})
    purchase_meds = sorted({r["medicine_name"] for r in recommendations if r["recommendation_type"] == "PURCHASE" and r["validation_status"] == "VALIDATED"})

    insights = [
        f"Analyzed {len(target_branch_ids)} branch(es) and {len(medicines)} medicines using a read-only database session.",
        f"Detected {len(findings)} total findings: {shortage_cnt} stock shortages, {surplus_cnt} surplus opportunities, and {expiry_cnt} expiration risks.",
        (
            f"Critical attention needed at: {', '.join(affected_branches[:4])}."
            if affected_branches
            else "No critical-severity stockouts detected across selected branches."
        ),
        (
            f"Safely transferable surplus identified at: {', '.join(surplus_branches[:4])}."
            if surplus_branches
            else "No surplus inventory flagged for inter-branch transfer."
        ),
        (
            f"Validated {validated_cnt} actionable recommendations ({transfer_cnt} transfers, {purchase_cnt} purchases) and rejected {rejected_cnt} unsafe/invalid proposals."
        ),
        (
            f"Medicines requiring external purchase: {', '.join(purchase_meds[:5])}."
            if purchase_meds
            else "All validated replenishment needs can be satisfied without external purchasing."
        ),
    ]

    duration_ms = max(1, round((time.perf_counter() - t_start) * 1000))
    rss_mb: float | None = None
    try:
        import resource  # POSIX / Railway Linux
        import sys as _sys

        max_rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        rss_mb = round(max_rss / (1024 * 1024) if _sys.platform == "darwin" else max_rss / 1024, 2)
    except Exception:
        rss_mb = None

    return {
        "audit_id": audit_id,
        "trace_id": trace_id,
        "snapshot_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
        "duration_ms": duration_ms,
        "memory_rss_mb": rss_mb,
        "branches_analyzed": len(target_branch_ids),
        "medicines_analyzed": len(medicines),
        "selected_branches_label": ", ".join(branch_names[b] for b in target_branch_ids) if selected_branches else "All Branches",
        "summary": {
            "shortage_issues": shortage_cnt,
            "surplus_issues": surplus_cnt,
            "expiration_risks": expiry_cnt,
            "transfer_opportunities": transfer_cnt,
            "purchase_recommendations": purchase_cnt,
            "data_inconsistencies": sum(1 for f in findings if f["problem_category"] == "DATA_INCONSISTENCY"),
            "validated_recommendations": validated_cnt,
            "rejected_recommendations": rejected_cnt,
        },
        "insights": insights,
        "findings": findings,
        "recommendations": recommendations,
        "validations": validations,
    }
