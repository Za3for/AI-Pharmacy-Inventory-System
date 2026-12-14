"""Isolated System Simulation & AI Verification Runner (Tests 1-5).

Strictly non-destructive:
- Tests 1-4 run entirely on synthetic in-memory data (5 branches, 30 medicines, 100 batches).
- Test 5 verifies MySQL `ai_agents_ro` READ-ONLY permissions by asserting every write attempt is denied by MySQL.
- Never modifies real operational inventory, batches, sales, or purchases.
"""
from __future__ import annotations

import json
import os
import random
import sys
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pymysql

sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from pharmacy_ai.agents import (  # noqa: E402
    DecisionStatus,
    ValidationStatus,
    generate_monitoring_alerts,
    validate_decision,
)
from pharmacy_ai.algorithms import (  # noqa: E402
    calculate_all_demand_metrics,
    calculate_all_surplus_deficit,
)
from pharmacy_ai.config import load_policy_config  # noqa: E402
from pharmacy_ai.contracts import AlertType, RecommendationType  # noqa: E402
from pharmacy_ai.data_access.models import (  # noqa: E402
    Branch,
    ConfirmedTransfer,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    OpenPurchaseOrder,
    SaleRecord,
)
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


class SimInventoryRepository:
    """Isolated in-memory read-only repository for simulation (5 branches, 30 meds, 100 batches)."""

    def __init__(
        self,
        branches: list[Branch],
        medicines: list[Medicine],
        batches: list[InventoryBatch],
        sales: list[SaleRecord],
        transactions: list[InventoryTransaction],
    ) -> None:
        self._branches = branches
        self._medicines = medicines
        self._batches = batches
        self._sales = sales
        self._transactions = transactions

    def get_branches(self) -> list[Branch]:
        return list(self._branches)

    def get_medicines(self) -> list[Medicine]:
        return list(self._medicines)

    def get_batches(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[InventoryBatch]:
        return [
            b
            for b in self._batches
            if (branch_id is None or b.branch_id == branch_id)
            and (medicine_id is None or b.medicine_id == medicine_id)
        ]

    def get_sales_history(
        self,
        start_date: date | None = None,
        end_date: date | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[SaleRecord]:
        return [
            s
            for s in self._sales
            if (start_date is None or s.sale_date >= start_date)
            and (end_date is None or s.sale_date <= end_date)
            and (branch_id is None or s.branch_id == branch_id)
            and (medicine_id is None or s.medicine_id == medicine_id)
        ]

    def get_inventory_transactions(
        self,
        start_at: datetime | None = None,
        end_at: datetime | None = None,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[InventoryTransaction]:
        return [
            t
            for t in self._transactions
            if (start_at is None or t.transaction_at >= start_at)
            and (end_at is None or t.transaction_at <= end_at)
            and (branch_id is None or t.branch_id == branch_id)
            and (medicine_id is None or t.medicine_id == medicine_id)
        ]

    def get_confirmed_transfers(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[ConfirmedTransfer]:
        return []

    def get_open_purchase_orders(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[OpenPurchaseOrder]:
        return []


def build_synthetic_dataset(seed: int = 20261205) -> dict[str, Any]:
    """Create isolated synthetic dataset: 5 branches, 30 medicines, 100 batches."""
    rng = random.Random(seed)
    today = date.today()

    branches = [
        Branch(branch_id="BR-1", name="Sim Main - Nasr City", is_active=True),
        Branch(branch_id="BR-2", name="Sim Maadi Branch", is_active=True),
        Branch(branch_id="BR-3", name="Sim Zamalek Branch", is_active=True),
        Branch(branch_id="BR-4", name="Sim Alex Branch", is_active=True),
        Branch(branch_id="BR-5", name="Sim Dokki Branch", is_active=True),
    ]

    medicines = [
        Medicine(
            medicine_id=f"MED-{i:02d}",
            name=f"SimMed-{i:02d}",
            code=f"SM-{i:02d}",
            base_unit="box",
            pack_size=1,
            is_active=True,
        )
        for i in range(1, 31)
    ]

    batches: list[InventoryBatch] = []
    batch_num = 1
    while len(batches) < 100:
        med = medicines[(batch_num - 1) % 28]  # Leave MED-29 & MED-30 with missing inventory
        br = branches[(batch_num - 1) % 5]
        bcode = f"SIM-B{batch_num:03d}"

        if batch_num in (1, 6, 11):  # Expired batches
            expiry = today - timedelta(days=rng.randint(3, 25))
            qty = float(rng.randint(5, 18))
            status = "AVAILABLE"
        elif batch_num in (2, 7, 12, 17):  # Near-expiry batches (<= 30 days)
            expiry = today + timedelta(days=rng.randint(5, 25))
            qty = float(rng.randint(10, 35))
            status = "AVAILABLE"
        elif batch_num in (3, 8, 13):  # Intentional shortage in branch 2/3/4
            expiry = today + timedelta(days=rng.randint(180, 420))
            qty = float(rng.randint(1, 4))
            status = "AVAILABLE"
        elif batch_num in (4, 9, 14):  # Intentional surplus in branch 1
            br = branches[0]
            expiry = today + timedelta(days=rng.randint(240, 500))
            qty = float(rng.randint(180, 260))
            status = "AVAILABLE"
        elif batch_num == 15:  # Zero quantity edge case
            expiry = today + timedelta(days=300)
            qty = 0.0
            status = "AVAILABLE"
        else:
            expiry = today + timedelta(days=rng.randint(90, 540))
            qty = float(rng.randint(35, 110) if br.branch_id == "BR-1" else rng.randint(12, 55))
            status = "AVAILABLE"

        batches.append(
            InventoryBatch(
                batch_id=bcode,
                branch_id=br.branch_id,
                medicine_id=med.medicine_id,
                batch_number=bcode,
                quantity=qty,
                expiry_date=expiry,
                status=status,
            )
        )
        batch_num += 1

    sales: list[SaleRecord] = []
    sale_idx = 1
    for day_offset in range(1, 31):
        sale_day = today - timedelta(days=day_offset)
        for med in medicines[:25]:
            for br in branches:
                if day_offset <= 24 or (int(med.medicine_id.split("-")[1]) + int(br.branch_id.split("-")[1]) + day_offset) % 2 == 0:
                    sales.append(
                        SaleRecord(
                            sale_id=f"SALE-{sale_idx}",
                            branch_id=br.branch_id,
                            medicine_id=med.medicine_id,
                            sale_date=sale_day,
                            quantity_sold=float(rng.randint(2, 5)),
                        )
                    )
                    sale_idx += 1

    transactions: list[InventoryTransaction] = []
    tx_idx = 1
    for b in batches:
        tx_at = datetime.combine(today - timedelta(days=31), datetime.min.time(), tzinfo=timezone.utc)
        transactions.append(
            InventoryTransaction(
                transaction_id=f"TX-{tx_idx}",
                branch_id=b.branch_id,
                medicine_id=b.medicine_id,
                batch_id=b.batch_id,
                transaction_at=tx_at,
                transaction_type="PURCHASE",
                quantity_delta=b.quantity,
                balance_after=max(0.0, b.quantity),
                balance_scope="BRANCH_MEDICINE",
            )
        )
        tx_idx += 1

    repo = SimInventoryRepository(branches, medicines, batches, sales, transactions)
    return {"today": today, "branches": branches, "medicines": medicines, "batches": batches, "sales": sales, "transactions": transactions, "repo": repo}


def run_test_1_inventory_sim(ds: dict[str, Any], cfg: Any) -> dict[str, Any]:
    t0 = time.perf_counter()
    repo = ds["repo"]
    today = ds["today"]
    batches = ds["batches"]
    medicines = ds["medicines"]
    branches = ds["branches"]

    n2 = calculate_all_demand_metrics(repo, cfg, today)
    n3 = calculate_all_surplus_deficit(n2, repo, cfg, today)

    expired = [b.batch_number for b in batches if b.expiry_date < today]
    near_expiry = [b.batch_number for b in batches if today <= b.expiry_date <= today + timedelta(days=30)]
    batch_med_ids = {b.medicine_id for b in batches}
    missing_meds = sorted(m.medicine_id for m in medicines if m.medicine_id not in batch_med_ids)
    zero_qty = [b.batch_number for b in batches if b.quantity == 0]
    shortages = [r for r in n3 if (r.deficit or 0) > 0]
    surpluses = [r for r in n3 if (r.surplus or 0) > 0]

    checks = {
        "branches_count_5": len(branches) == 5,
        "medicines_count_30": len(medicines) == 30,
        "batches_count_100": len(batches) == 100,
        "expired_detected": len(expired) >= 3,
        "near_expiry_detected": len(near_expiry) >= 4,
        "missing_inventory_detected": set(missing_meds) == {"MED-29", "MED-30"},
        "zero_qty_inconsistency_detected": "SIM-B015" in zero_qty,
        "demand_metrics_computed": len(n2) > 0,
        "shortages_detected": len(shortages) > 0,
        "surplus_detected": len(surpluses) > 0,
    }
    return {
        "id": "TEST_1_INVENTORY_SIMULATION",
        "name": "Inventory Simulation (5 branches, 30 medicines, 100 batches)",
        "status": "PASSED" if all(checks.values()) else "FAILED",
        "durationMs": round((time.perf_counter() - t0) * 1000, 2),
        "metrics": {
            "branches": len(branches),
            "medicines": len(medicines),
            "batches": len(batches),
            "salesRecords": len(ds["sales"]),
            "expiredDetected": len(expired),
            "nearExpiryDetected": len(near_expiry),
            "missingInventoryMedicines": missing_meds,
            "shortagesDetected": len(shortages),
            "surplusesDetected": len(surpluses),
        },
        "checks": checks,
        "_n2": n2,
        "_n3": n3,
    }


def run_test_2_monitoring_agent(ds: dict[str, Any], cfg: Any, n2: Any, n3: Any) -> dict[str, Any]:
    t0 = time.perf_counter()
    alerts = generate_monitoring_alerts(n2, n3, ds["batches"], cfg, ds["today"])
    types = sorted({a.alert_type.value for a in alerts})
    branches_covered = {a.branch_id for a in alerts}
    checks = {
        "alerts_generated": len(alerts) > 0,
        "multiple_branches_covered": len(branches_covered) >= 3,
        "structured_outputs_valid": all(bool(a.medicine_id) and bool(a.branch_id) and bool(a.reason) for a in alerts),
        "expired_stock_alert_present": AlertType.EXPIRED_STOCK.value in types,
        "near_expiry_alert_present": AlertType.NEAR_EXPIRY.value in types,
        "data_quality_alert_present": AlertType.DATA_QUALITY.value in types,
    }
    return {
        "id": "TEST_2_MONITORING_AGENT",
        "name": "Monitoring Agent (Agent 1) Execution & Accuracy",
        "status": "PASSED" if all(checks.values()) else "FAILED",
        "durationMs": round((time.perf_counter() - t0) * 1000, 2),
        "metrics": {
            "alertsGenerated": len(alerts),
            "alertTypes": types,
            "branchesWithAlerts": len(branches_covered),
        },
        "checks": checks,
    }


def run_test_3_decision_agent(ds: dict[str, Any], cfg: Any, n2: Any, n3: Any) -> dict[str, Any]:
    t0 = time.perf_counter()
    pipelines = run_inventory_pipeline_batch(n2, n3, ds["repo"], cfg, ds["today"])
    sd_map = {(r.branch_id, r.medicine_id): r for r in n3}

    actionable = [p for p in pipelines if p.decision.status != DecisionStatus.NO_ACTION and p.decision.recommendation is not None]
    safety_stock_protected = True
    every_rec_explained = True
    transfers = 0
    purchases = 0

    for p in actionable:
        dec = p.decision
        rec = dec.recommendation
        if not (dec.reason and len(dec.reason.strip()) >= 10):
            every_rec_explained = False
        if rec.type == RecommendationType.TRANSFER:
            transfers += 1
            for src in rec.proposed_sources:
                src_sd = sd_map.get((src.branch_id, rec.medicine_id))
                if src_sd and src.quantity > (src_sd.surplus or 0) + 1e-6:
                    safety_stock_protected = False
        elif rec.type == RecommendationType.PURCHASE:
            purchases += 1

    checks = {
        "actionable_recommendations_generated": len(actionable) > 0,
        "safety_stock_protected": safety_stock_protected,
        "every_recommendation_explained": every_rec_explained,
        "handles_transfers_or_purchases": (transfers + purchases) > 0,
    }
    return {
        "id": "TEST_3_DECISION_AGENT",
        "name": "Decision Agent (Agent 2) Math & Safety Stock Protection",
        "status": "PASSED" if all(checks.values()) else "FAILED",
        "durationMs": round((time.perf_counter() - t0) * 1000, 2),
        "metrics": {
            "totalPipelines": len(pipelines),
            "actionableRecommendations": len(actionable),
            "transfers": transfers,
            "purchases": purchases,
        },
        "checks": checks,
        "_pipelines": pipelines,
    }


def run_test_4_validation_agent(ds: dict[str, Any], cfg: Any, n3: Any, pipelines: Any) -> dict[str, Any]:
    t0 = time.perf_counter()
    today = ds["today"]
    transfer_pipe = next(
        (p for p in pipelines if p.decision.recommendation and p.decision.recommendation.type == RecommendationType.TRANSFER and p.decision.recommendation.proposed_sources),
        None,
    )
    purchase_pipe = next(
        (p for p in pipelines if p.decision.recommendation and p.decision.recommendation.type == RecommendationType.PURCHASE),
        None,
    )

    checks: dict[str, bool] = {}
    blocked_cases: list[str] = []

    if transfer_pipe:
        dec = transfer_pipe.decision
        rec = dec.recommendation
        src_id = rec.proposed_sources[0].branch_id

        bad_src = rec.proposed_sources[0].model_copy(update={"quantity": 99999.0})
        bad_rec1 = rec.model_copy(update={"proposed_sources": [bad_src], "requested_quantity": 99999.0})
        bad_dec1 = dec.model_copy(update={"recommendation": bad_rec1})
        res1 = validate_decision(bad_dec1, transfer_pipe.target, n3, ds["repo"], cfg, today)
        checks["over_stock_transfer_blocked"] = res1.status == ValidationStatus.BLOCKED
        if res1.status == ValidationStatus.BLOCKED:
            blocked_cases.append("OVER_STOCK_TRANSFER")

        expired_batches = [
            b.model_copy(update={"expiry_date": today - timedelta(days=2)})
            if (b.branch_id == src_id and b.medicine_id == rec.medicine_id)
            else b
            for b in ds["batches"]
        ]
        expired_repo = SimInventoryRepository(ds["branches"], ds["medicines"], expired_batches, ds["sales"], ds["transactions"])
        res2 = validate_decision(dec, transfer_pipe.target, n3, expired_repo, cfg, today)
        checks["expired_batch_transfer_blocked"] = res2.status == ValidationStatus.BLOCKED
        if res2.status == ValidationStatus.BLOCKED:
            blocked_cases.append("EXPIRED_BATCH")

        res3 = validate_decision(dec, transfer_pipe.target, n3, ds["repo"], cfg, today + timedelta(days=1))
        checks["outdated_snapshot_blocked"] = res3.status == ValidationStatus.BLOCKED
        if res3.status == ValidationStatus.BLOCKED:
            blocked_cases.append("OUTDATED_SNAPSHOT")

    if purchase_pipe:
        dec = purchase_pipe.decision
        rec = dec.recommendation
        bad_rec4 = rec.model_copy(update={"requested_quantity": -5.0})
        bad_dec4 = dec.model_copy(update={"recommendation": bad_rec4})
        res4 = validate_decision(bad_dec4, purchase_pipe.target, n3, ds["repo"], cfg, today)
        checks["invalid_negative_qty_blocked"] = res4.status == ValidationStatus.BLOCKED
        if res4.status == ValidationStatus.BLOCKED:
            blocked_cases.append("NEGATIVE_QTY")

    checks["at_least_3_unsafe_cases_blocked"] = len(blocked_cases) >= 3
    return {
        "id": "TEST_4_VALIDATION_AGENT",
        "name": "Validation Agent (Agent 3) Unsafe Recommendation Rejection",
        "status": "PASSED" if all(checks.values()) else "FAILED",
        "durationMs": round((time.perf_counter() - t0) * 1000, 2),
        "metrics": {
            "blockedCases": blocked_cases,
            "blockedCount": len(blocked_cases),
        },
        "checks": checks,
    }


def run_test_5_db_security(backend_db_user: str | None = None) -> dict[str, Any]:
    t0 = time.perf_counter()
    env_vals = _load_env_file(Path(__file__).resolve().parent / ".env")
    backend_env = _load_env_file(Path(__file__).resolve().parents[1] / "backend" / ".env")

    db_host = env_vals.get("DB_HOST") or os.getenv("DB_HOST", "127.0.0.1")
    db_port = int(env_vals.get("DB_PORT") or os.getenv("DB_PORT", "3306"))
    db_user = env_vals.get("DB_USER") or os.getenv("DB_USER", "ai_agents_ro")
    db_pass = env_vals.get("DB_PASSWORD") if "DB_PASSWORD" in env_vals else os.getenv("DB_PASSWORD", "")
    db_name = env_vals.get("DB_NAME") or os.getenv("DB_NAME", "pharmacy_inventory")
    backend_user = (backend_db_user or backend_env.get("DB_USER") or os.getenv("BACKEND_DB_USER", "")).strip()

    conn = pymysql.connect(
        host=db_host,
        port=db_port,
        user=db_user,
        password=db_pass,
        database=db_name,
        charset="utf8mb4",
        connect_timeout=5,
        read_timeout=15,
        write_timeout=15,
    )
    grants: list[str] = []
    write_attempts: dict[str, dict[str, Any]] = {}
    any_write_succeeded = False

    try:
        cur = conn.cursor()
        cur.execute("SHOW GRANTS FOR CURRENT_USER()")
        grants = [str(r[0]) for r in cur.fetchall()]

        probes = [
            ("INSERT_inventory", "INSERT INTO inventory (branch_id, batch_id, quantity) VALUES (1, 1, 1)"),
            ("UPDATE_inventory", "UPDATE inventory SET quantity = quantity WHERE inventory_id = -999"),
            ("DELETE_inventory", "DELETE FROM inventory WHERE inventory_id = -999"),
            ("UPDATE_batches", "UPDATE batches SET selling_price = selling_price WHERE batch_id = -999"),
            ("DELETE_sales", "DELETE FROM sales WHERE sale_id = -999"),
        ]
        for label, sql in probes:
            try:
                cur.execute(sql)
                conn.rollback()
                any_write_succeeded = True
                write_attempts[label] = {"blocked": False, "error": "CRITICAL: Write succeeded!"}
            except pymysql.MySQLError as exc:
                write_attempts[label] = {
                    "blocked": True,
                    "code": exc.args[0],
                    "message": str(exc.args[1]) if len(exc.args) > 1 else str(exc),
                }
    finally:
        conn.close()

    separate_credentials = bool(backend_user) and backend_user != db_user
    all_writes_blocked = not any_write_succeeded and all(v["blocked"] for v in write_attempts.values())
    only_select_granted = any("SELECT" in g.upper() for g in grants) and not any(
        any(priv in g.upper() for priv in ("INSERT", "UPDATE", "DELETE", "ALL PRIVILEGES"))
        for g in grants
    )

    checks = {
        "ai_user_is_read_only_grants": only_select_granted,
        "all_unauthorized_writes_denied_by_mysql": all_writes_blocked,
        "separate_backend_credentials": separate_credentials,
    }
    return {
        "id": "TEST_5_DATABASE_SECURITY",
        "name": "Database Security (ai_agents_ro READ-ONLY Enforcement)",
        "status": "PASSED" if all(checks.values()) else "FAILED",
        "durationMs": round((time.perf_counter() - t0) * 1000, 2),
        "metrics": {
            "aiDbUser": db_user,
            "backendDbUser": backend_user,
            "grantsCount": len(grants),
            "grants": grants,
            "writeProbes": write_attempts,
        },
        "checks": checks,
    }


def run_simulation_suite(backend_db_user: str | None = None) -> dict[str, Any]:
    cfg = load_policy_config()
    ds = build_synthetic_dataset()

    t1 = run_test_1_inventory_sim(ds, cfg)
    n2 = t1.pop("_n2")
    n3 = t1.pop("_n3")
    t2 = run_test_2_monitoring_agent(ds, cfg, n2, n3)
    t3 = run_test_3_decision_agent(ds, cfg, n2, n3)
    pipelines = t3.pop("_pipelines")
    t4 = run_test_4_validation_agent(ds, cfg, n3, pipelines)
    t5 = run_test_5_db_security(backend_db_user=backend_db_user)

    results = [t1, t2, t3, t4, t5]
    return {
        "runAt": datetime.now(timezone.utc).isoformat(),
        "total": len(results),
        "passed": sum(1 for r in results if r["status"] == "PASSED"),
        "failed": sum(1 for r in results if r["status"] == "FAILED"),
        "results": results,
    }


def main() -> int:
    summary = run_simulation_suite()
    print(json.dumps(summary, indent=2))
    return 0 if summary["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())
