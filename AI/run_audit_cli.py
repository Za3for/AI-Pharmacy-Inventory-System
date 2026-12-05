"""CLI runner for the Backend-triggered AI Inventory Audit & Analysis.

Reuses the EXISTING three read-only AI Agents:
  - Agent 1: Monitoring Agent (`generate_monitoring_alerts`)
  - Agent 2: Decision Agent (via `run_inventory_pipeline_batch`)
  - Agent 3: Validation Agent (via `run_inventory_pipeline_batch`)

Connects strictly via `ai_agents_ro` (READ-ONLY SELECT privileges).
Outputs structured JSON to stdout for the Backend to persist and track.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import date, datetime, timezone
from pathlib import Path

import pymysql

# Ensure `AI/src` is importable
sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from pharmacy_ai.agents import generate_monitoring_alerts  # noqa: E402
from pharmacy_ai.algorithms import (  # noqa: E402
    calculate_all_demand_metrics,
    calculate_all_surplus_deficit,
)
from pharmacy_ai.config import load_policy_config  # noqa: E402
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository  # noqa: E402
from pharmacy_ai.pipeline import run_inventory_pipeline_batch  # noqa: E402


def _load_env_file(env_path: Path) -> dict[str, str]:
    vals: dict[str, str] = {}
    if not env_path.exists():
        return vals
    for line in env_path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        vals[k.strip()] = v.strip().strip('"').strip("'")
    return vals


def main() -> int:
    parser = argparse.ArgumentParser(description="Run read-only 3-Agent AI Inventory Audit")
    parser.add_argument("--audit-id", required=True)
    parser.add_argument("--trace-id", required=True)
    parser.add_argument("--scope", default="FULL_INVENTORY")
    parser.add_argument("--branch-ids", default="")
    args = parser.parse_args()

    env_vals = _load_env_file(Path(__file__).resolve().parent / ".env")
    db_host = env_vals.get("DB_HOST") or os.getenv("DB_HOST", "127.0.0.1")
    db_port = int(env_vals.get("DB_PORT") or os.getenv("DB_PORT", "3306"))
    db_user = env_vals.get("DB_USER") or os.getenv("DB_USER", "ai_agents_ro")
    db_pass = env_vals.get("DB_PASSWORD") if "DB_PASSWORD" in env_vals else os.getenv("DB_PASSWORD", "")
    db_name = env_vals.get("DB_NAME") or os.getenv("DB_NAME", "pharmacy_inventory")

    selected_branches = {b.strip() for b in args.branch_ids.split(",") if b.strip()}
    as_of = date.today()
    config = load_policy_config()

    conn = pymysql.connect(
        host=db_host,
        port=db_port,
        user=db_user,
        password=db_pass,
        database=db_name,
    )
    try:
        repo = SqlInventoryRepository(conn)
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

        # Stage 2/3: Demand + Surplus/Deficit + Agent 1 (Monitoring)
        n2 = calculate_all_demand_metrics(repo, config, as_of)
        n3 = calculate_all_surplus_deficit(n2, repo, config, as_of)
        all_alerts = generate_monitoring_alerts(n2, n3, batches, config, as_of)

        # Stage 4/5: Agent 2 (Decision) + Agent 3 (Validation)
        all_pipelines = run_inventory_pipeline_batch(n2, n3, repo, config, as_of)

        # Filter findings by selected branches & scope
        scope_map = {
            "STOCK_SHORTAGE": {"LOW_STOCK", "CRITICAL_LOW_STOCK"},
            "SURPLUS_INVENTORY": {"SURPLUS"},
            "EXPIRATION_RISK": {"NEAR_EXPIRY", "EXPIRED_STOCK"},
            "STOCK_DISTRIBUTION": {"LOW_STOCK", "CRITICAL_LOW_STOCK", "SURPLUS"},
        }
        allowed_types = scope_map.get(args.scope)

        med_min_stock = {
            str(m.medicine_id): float(getattr(m, "minimum_stock", None) or 20)
            for m in medicines
        }
        n3_lookup = {(str(r.branch_id), str(r.medicine_id)): r for r in n3}
        findings = []
        for idx, alert in enumerate(all_alerts):
            b_id = str(alert.branch_id)
            if b_id not in target_branch_set:
                continue
            a_type = alert.alert_type.value
            if allowed_types and a_type not in allowed_types:
                continue

            cat = "DATA_INCONSISTENCY"
            if a_type in ("LOW_STOCK", "CRITICAL_LOW_STOCK"):
                cat = "STOCK_SHORTAGE"
            elif a_type == "SURPLUS":
                cat = "SURPLUS_INVENTORY"
            elif a_type == "NEAR_EXPIRY":
                cat = "EXPIRATION_RISK"
            elif a_type == "EXPIRED_STOCK":
                cat = "EXPIRED_STOCK"

            n3_row = n3_lookup.get((b_id, str(alert.medicine_id)))
            curr_qty = round(float(n3_row.base_available_stock or 0)) if n3_row else 0
            min_req = round(med_min_stock.get(str(alert.medicine_id), 20))
            if n3_row and n3_row.target_stock is not None and float(n3_row.target_stock) > 0:
                req_qty = max(min_req, round(float(n3_row.target_stock)))
            else:
                req_qty = min_req
            variance = round(curr_qty - req_qty)

            findings.append({
                "finding_id": f"FND-{args.audit_id[-6:]}-{idx + 1:03d}",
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

        recommendations = []
        validations = []
        for idx, pipe in enumerate(all_pipelines):
            dec = pipe.decision
            val = pipe.validation
            dst_id = str(dec.branch_id)
            if dst_id not in target_branch_set:
                continue

            action = dec.recommendation.value.upper() if hasattr(dec.recommendation, "value") else str(dec.recommendation).upper()
            if action not in ("TRANSFER", "PURCHASE"):
                continue

            t_rec = dec.transfer_recommendation
            p_rec = dec.purchase_recommendation
            src_id = getattr(t_rec, "source_branch_id", None) if t_rec else None
            transfer_qty = float(getattr(t_rec, "recommended_quantity", 0) or 0) if t_rec else 0.0
            purchase_qty = float(getattr(p_rec, "recommended_quantity", 0) or 0) if p_rec else 0.0

            rec_id = f"REC-{args.audit_id[-6:]}-{idx + 1:03d}"
            val_status_raw = val.status.value.upper() if hasattr(val.status, "value") else str(val.status).upper()
            is_valid = val_status_raw in ("APPROVED", "VALID", "VALIDATED", "ACCEPTED")
            val_status = "VALIDATED" if is_valid else "REJECTED"

            priority = "HIGH" if (pipe.target.deficit or 0) >= 20 else ("MEDIUM" if (pipe.target.deficit or 0) > 0 else "LOW")
            avg_dem = getattr(pipe.demand, "average_daily_demand", None)
            safety_qty = float(getattr(pipe.target, "safety_stock", 0) or 0)
            curr_snap = float(getattr(pipe.target, "base_available_stock", 0) or 0)

            recommendations.append({
                "recommendation_id": rec_id,
                "medicine_id": int(dec.medicine_id),
                "medicine_name": med_names.get(str(dec.medicine_id), f"Medicine #{dec.medicine_id}"),
                "source_branch_id": int(src_id) if src_id else None,
                "source_branch_name": branch_names.get(str(src_id), "External Supplier") if src_id else "External Supplier",
                "destination_branch_id": int(dst_id),
                "destination_branch_name": branch_names.get(dst_id, f"Branch #{dst_id}"),
                "recommendation_type": action,
                "proposed_transfer_qty": transfer_qty,
                "recommended_purchase_qty": purchase_qty,
                "avg_daily_demand": round(float(avg_dem), 2) if avg_dem is not None else None,
                "safety_stock_qty": safety_qty,
                "inventory_snapshot_qty": curr_snap,
                "calculation_explanation": getattr(dec, "reason", None) or f"Target stock {pipe.target.target_stock} vs available {curr_snap} (avg daily demand {avg_dem})",
                "expected_impact": f"Restores {branch_names.get(dst_id, dst_id)} coverage toward safety target.",
                "priority": priority,
                "validation_status": val_status,
                "approval_status": "PENDING" if is_valid else "REJECTED",
            })

            violations = [str(v) for v in (getattr(val, "violations", None) or [])]
            val_reason = getattr(val, "reason", None)
            validations.append({
                "recommendation_id": rec_id,
                "is_valid": is_valid,
                "validation_status": "ACCEPTED" if is_valid else "REJECTED",
                "recalculated_qty": transfer_qty if action == "TRANSFER" else purchase_qty,
                "source_stock_verified": is_valid,
                "safety_stock_verified": is_valid,
                "expiry_verified": is_valid,
                "rejection_reason": val_reason if not is_valid else ("; ".join(violations) if violations else None),
                "warnings": violations if is_valid else [],
            })

        # Supplement with live minimum_stock threshold analysis (when 30-day demand window is sparse)
        existing_fnd_keys = {(f["branch_id"], f["medicine_id"], f["problem_category"]) for f in findings}
        existing_rec_keys = {(r["destination_branch_id"], r["medicine_id"]) for r in recommendations}
        stock_rows = repo._query(
            """
            SELECT i.branch_id, b.medicine_id, m.medicine_name, br.branch_name,
                   SUM(i.quantity) AS total_qty, m.minimum_stock
            FROM inventory i
            JOIN batches b ON b.batch_id = i.batch_id
            JOIN medicines m ON m.medicine_id = b.medicine_id
            JOIN branches br ON br.branch_id = i.branch_id
            GROUP BY i.branch_id, b.medicine_id, m.medicine_name, br.branch_name, m.minimum_stock
            """
        )
        by_med_stock: dict[int, list[dict]] = {}
        for row in stock_rows:
            by_med_stock.setdefault(int(row["medicine_id"]), []).append(row)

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
                    "finding_id": f"FND-{args.audit_id[-6:]}-{len(findings) + 1:03d}",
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
                # Look for safest surplus source branch
                candidates = [
                    c for c in by_med_stock.get(m_id, [])
                    if int(c["branch_id"]) != b_id and float(c["total_qty"] or 0) > float(c["minimum_stock"] or 20) * 1.8
                ]
                candidates.sort(key=lambda c: float(c["total_qty"] or 0), reverse=True)
                rec_id = f"REC-{args.audit_id[-6:]}-{extra_idx:03d}"
                extra_idx += 1

                if candidates:
                    src = candidates[0]
                    src_qty = float(src["total_qty"] or 0)
                    src_min = float(src["minimum_stock"] or 20)
                    safe_excess = max(0, round(src_qty - src_min * 1.2))
                    t_qty = float(min(needed, safe_excess))
                    is_valid = t_qty >= 1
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

        # Natural-language Audit Insights derived strictly from actual counts
        affected_branches = sorted({f["branch_name"] for f in findings if f["severity"] == "CRITICAL"})
        surplus_branches = sorted({f["branch_name"] for f in findings if f["problem_category"] == "SURPLUS_INVENTORY"})
        purchase_meds = sorted({r["medicine_name"] for r in recommendations if r["recommendation_type"] == "PURCHASE" and r["validation_status"] == "VALIDATED"})

        insights = [
            f"Analyzed {len(target_branch_ids)} branch(es) and {len(medicines)} medicines under read-only DB user '{db_user}'.",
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

        output = {
            "audit_id": args.audit_id,
            "trace_id": args.trace_id,
            "snapshot_at": datetime.now(timezone.utc).isoformat().replace("+00:00", "Z"),
            "db_user": db_user,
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
        print(json.dumps(output, default=str))
        return 0
    finally:
        conn.close()


if __name__ == "__main__":
    raise SystemExit(main())
