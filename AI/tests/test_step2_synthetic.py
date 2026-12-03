"""Tests for Step 2: deterministic synthetic dataset, invariants, and golden scenarios."""

from __future__ import annotations

import ast
import csv
import hashlib
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from pathlib import Path

import pytest

from pharmacy_ai.config import (
    AllocationRankingWeightsConfig,
    BatchStatusRulesConfig,
    ConfigParam,
    DemandPolicyConfig,
    ExpiryAndTransferPolicyConfig,
    InventoryPolicyConfig,
    PolicyConfig,
    RoundingAndPackPolicyConfig,
)
from pharmacy_ai.data_access import CsvDataRepository
from pharmacy_ai.synthetic import generate_synthetic_dataset

AS_OF = date(2026, 12, 1)


@pytest.fixture()
def pinned_golden_config() -> PolicyConfig:
    """Pinned PolicyConfig independent of config/policy_config.json."""
    meta = {"status": "pinned test fixture", "todo": "N/A"}
    return PolicyConfig(
        algorithm_version="1.0.0-test",
        demand=DemandPolicyConfig(
            demand_window_days=ConfigParam(value=30, **meta),
            min_valid_sales_days=ConfigParam(value=7, **meta),
            fallback_lookback_days=ConfigParam(value=None, **meta),
            stockout_handling_mode=ConfigParam(value="exclude_stockout_days", **meta),
            day_boundary_timezone=ConfigParam(value="UTC", **meta),
            volatility_moderate_cv_threshold=ConfigParam(value=0.5, **meta),
            volatility_high_cv_threshold=ConfigParam(value=1.0, **meta),
        ),
        inventory_policy=InventoryPolicyConfig(
            default_lead_time_days=ConfigParam(value=3, **meta),
            branch_lead_time_overrides_days=ConfigParam(value={}, **meta),
            branch_pair_lead_time_overrides_days=ConfigParam(value={}, **meta),
            safety_stock_days=ConfigParam(value=5, **meta),
            cycle_cover_days=ConfigParam(value=6, **meta),
            retention_stock_days=ConfigParam(value=7, **meta),
            count_confirmed_incoming_transfers_as_effective_stock=ConfigParam(value=True, **meta),
            count_confirmed_outgoing_transfers_as_deduction=ConfigParam(value=True, **meta),
            count_open_purchase_orders_as_effective_stock=ConfigParam(value=True, **meta),
            open_po_max_arrival_days=ConfigParam(value=14, **meta),
        ),
        expiry_and_transfer=ExpiryAndTransferPolicyConfig(
            near_expiry_alert_days=ConfigParam(value=60, **meta),
            min_remaining_shelf_life_on_arrival_days=ConfigParam(value=30, **meta),
            min_transfer_quantity=ConfigParam(value=1, **meta),
            max_sources_per_transfer=ConfigParam(value=3, **meta),
        ),
        rounding_and_pack_policy=RoundingAndPackPolicyConfig(
            respect_medicine_pack_size=ConfigParam(value=True, **meta),
            pack_size_rounding_mode=ConfigParam(value="round_up_to_pack", **meta),
            allow_fractional_units=ConfigParam(value=False, **meta),
        ),
        allocation_ranking_weights=AllocationRankingWeightsConfig(
            weight_transferable_surplus=ConfigParam(value=0.3, **meta),
            weight_post_transfer_coverage=ConfigParam(value=0.3, **meta),
            weight_expiry_urgency_fefo=ConfigParam(value=0.25, **meta),
            weight_lead_time=ConfigParam(value=0.15, **meta),
        ),
        batch_status_rules=BatchStatusRulesConfig(
            transferable_statuses=ConfigParam(value=["AVAILABLE"], **meta),
            non_transferable_statuses=ConfigParam(
                value=["EXPIRED", "INVALID", "RESERVED", "UNAVAILABLE", "QUARANTINED"],
                **meta,
            ),
        ),
    )


def _sha256_tree(root: Path) -> dict[str, str]:
    hashes: dict[str, str] = {}
    for file_path in sorted(root.glob("*.csv")):
        raw = file_path.read_bytes()
        assert b"\r\n" not in raw, f"CRLF found in {file_path.name}"
        hashes[file_path.name] = hashlib.sha256(raw).hexdigest()
    return hashes


def _get_window_valid_and_stockout_days(
    repo: CsvDataRepository,
    branch_id: str,
    medicine_id: str,
    as_of: date,
    window_days: int = 30,
) -> tuple[set[date], set[date]]:
    """Classify each day in window by end-of-day ledger balance (>0 valid, ==0 stockout)."""
    txs = repo.get_inventory_transactions(branch_id=branch_id, medicine_id=medicine_id)
    txs.sort(key=lambda t: t.transaction_at)
    window_start = as_of - timedelta(days=window_days - 1)
    valid_days: set[date] = set()
    stockout_days: set[date] = set()
    for offset in range(window_days):
        day = window_start + timedelta(days=offset)
        day_end = datetime.combine(day, time(23, 59, 59), tzinfo=timezone.utc)
        latest_balance: float | None = None
        for tx in txs:
            if tx.transaction_at <= day_end:
                latest_balance = tx.balance_after
            else:
                break
        if latest_balance is not None and latest_balance <= 0.0:
            stockout_days.add(day)
        else:
            valid_days.add(day)
    return valid_days, stockout_days


def test_determinism_sha256_and_lf_line_endings(tmp_path: Path) -> None:
    d1, e1 = generate_synthetic_dataset(tmp_path / "run1" / "data", tmp_path / "run1" / "eval", as_of=AS_OF, seed=42)
    d2, e2 = generate_synthetic_dataset(tmp_path / "run2" / "data", tmp_path / "run2" / "eval", as_of=AS_OF, seed=42)

    assert _sha256_tree(d1) == _sha256_tree(d2)
    assert _sha256_tree(e1) == _sha256_tree(e2)
    assert len(_sha256_tree(d1)) == 7
    assert "ground_truth_demand.csv" in _sha256_tree(e1)


def test_repository_compatibility_and_ledger_invariants(tmp_path: Path) -> None:
    data_dir, _ = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)

    branches = repo.get_branches()
    medicines = repo.get_medicines()
    batches = repo.get_batches()
    sales = repo.get_sales_history()
    txs = repo.get_inventory_transactions()

    assert len(branches) == 3
    assert len(medicines) == 15

    # Invariant 1: Per-batch sum of quantity_delta == batch.quantity
    delta_by_batch: dict[str, float] = defaultdict(float)
    tx_by_ref: dict[str, list] = defaultdict(list)
    for tx in txs:
        assert tx.balance_after >= 0.0
        assert tx.batch_id is not None
        delta_by_batch[tx.batch_id] += tx.quantity_delta
        if tx.reference_id is not None:
            tx_by_ref[tx.reference_id].append(tx)

    for batch in batches:
        assert delta_by_batch[batch.batch_id] == pytest.approx(batch.quantity)

    # Invariant 2: Every non-cancelled sale has matching SALE (and RETURN if applicable) ledger entries
    for sale in sales:
        linked = tx_by_ref.get(sale.sale_id, [])
        if sale.is_cancelled:
            assert linked == []
        else:
            sale_deltas = sum(t.quantity_delta for t in linked if t.transaction_type == "SALE")
            return_deltas = sum(t.quantity_delta for t in linked if t.transaction_type == "RETURN")
            assert sale_deltas == pytest.approx(-(sale.quantity_sold - sale.cancelled_quantity))
            assert return_deltas == pytest.approx(sale.returned_quantity)


def test_eval_ground_truth_never_imported_by_operational_modules() -> None:
    src_root = Path(__file__).resolve().parents[1] / "src" / "pharmacy_ai"
    forbidden_tokens = ("ground_truth_demand", "pharmacy_ai.synthetic", "pharmacy_ai.evaluation")
    allowed_packages = {"synthetic", "evaluation"}

    for py_file in src_root.rglob("*.py"):
        rel_parts = py_file.relative_to(src_root).parts
        if rel_parts[0] in allowed_packages:
            continue
        source = py_file.read_text(encoding="utf-8")
        tree = ast.parse(source, filename=str(py_file))
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    assert not any(tok in alias.name for tok in forbidden_tokens), f"{py_file} imports {alias.name}"
            elif isinstance(node, ast.ImportFrom) and node.module:
                assert not any(tok in node.module for tok in forbidden_tokens), f"{py_file} imports {node.module}"
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                assert "ground_truth_demand" not in node.value, f"{py_file} references ground_truth_demand"


def test_golden_scenarios_hand_computable_numbers(
    tmp_path: Path,
    pinned_golden_config: PolicyConfig,
) -> None:
    data_dir, eval_dir = generate_synthetic_dataset(tmp_path / "data", tmp_path / "eval", as_of=AS_OF, seed=42)
    repo = CsvDataRepository(data_dir)
    window_start = AS_OF - timedelta(days=pinned_golden_config.demand.demand_window_days.value - 1)
    target_days = pinned_golden_config.get_target_cover_days("BR-1")
    retention_days = pinned_golden_config.inventory_policy.retention_stock_days.value
    assert target_days == 14

    # MED-G1: Partial reservation + FEFO + BR-3 surplus 0 + source below own target check
    g1_br1_sales = sum(s.net_quantity_sold for s in repo.get_sales_history(window_start, AS_OF, "BR-1", "MED-G1"))
    assert g1_br1_sales == pytest.approx(60.0)
    assert g1_br1_sales / 30.0 == pytest.approx(2.0)
    g1_br1_stock = sum(b.unreserved_quantity for b in repo.get_batches("BR-1", "MED-G1"))
    assert g1_br1_stock == pytest.approx(4.0)
    g1_br2_batches = {b.batch_id: b for b in repo.get_batches("BR-2", "MED-G1")}
    assert g1_br2_batches["B-G1-OLD"].quantity == pytest.approx(20.0)
    assert g1_br2_batches["B-G1-OLD"].reserved_quantity == pytest.approx(10.0)
    assert g1_br2_batches["B-G1-OLD"].unreserved_quantity == pytest.approx(10.0)
    assert g1_br2_batches["B-G1-NEW"].unreserved_quantity == pytest.approx(40.0)
    assert sum(b.unreserved_quantity for b in repo.get_batches("BR-3", "MED-G1")) == pytest.approx(7.0)
    # After transferring 24 from BR-2, BR-2 stays at 26 >= retention (14) but < own target (28)
    assert 50.0 - 24.0 < 2.0 * target_days

    # MED-G2: Expired + expiring before arrival (20d - 3d = 17d < 30d) + conservative retention
    g2_valid_days, g2_stockout_days = _get_window_valid_and_stockout_days(repo, "BR-1", "MED-G2", AS_OF)
    g2_br1_sales_on_valid = sum(
        s.net_quantity_sold
        for s in repo.get_sales_history(window_start, AS_OF, "BR-1", "MED-G2")
        if s.sale_date in g2_valid_days
    )
    assert len(g2_stockout_days) == 3
    assert len(g2_valid_days) == 27
    assert g2_br1_sales_on_valid / len(g2_valid_days) == pytest.approx(2.0)
    g2_br2_batches = {b.batch_id: b for b in repo.get_batches("BR-2", "MED-G2")}
    assert g2_br2_batches["B-G2-EXP"].status == "EXPIRED"
    assert g2_br2_batches["B-G2-EXP"].quantity == pytest.approx(50.0)
    assert (g2_br2_batches["B-G2-SOON"].expiry_date - (AS_OF + timedelta(days=3))).days == 17
    assert g2_br2_batches["B-G2-VALID"].unreserved_quantity == pytest.approx(20.0)
    # Conservative rule: B-G2-SOON does not count toward BR-2 retention (7), so transferable = 13
    assert 20.0 - 1.0 * retention_days == pytest.approx(13.0)
    assert sum(b.unreserved_quantity for b in repo.get_batches("BR-3", "MED-G2")) == pytest.approx(7.0)

    # MED-G3: Retention protection + multi-source split + deficit (36) > total supply (22)
    assert sum(b.unreserved_quantity for b in repo.get_batches("BR-1", "MED-G3")) == pytest.approx(6.0)
    br2_g3 = sum(b.unreserved_quantity for b in repo.get_batches("BR-2", "MED-G3"))
    br3_g3 = sum(b.unreserved_quantity for b in repo.get_batches("BR-3", "MED-G3"))
    assert br2_g3 == pytest.approx(24.0)  # Starts below own target (28), surplus = 24 - 14 = 10
    assert br3_g3 == pytest.approx(19.0)  # Surplus = 19 - 7 = 12, ends at 7 < own target (14)
    assert (br2_g3 - 2.0 * retention_days) + (br3_g3 - 1.0 * retention_days) == pytest.approx(22.0)

    # MED-G4: Zero demand with small unsold stock at BR-1, BR-3 (0 stockouts) + near expiry at BR-2
    for br in ("BR-1", "BR-2", "BR-3"):
        _, br_stockouts = _get_window_valid_and_stockout_days(repo, br, "MED-G4", AS_OF)
        assert len(br_stockouts) == 0
        assert sum(s.net_quantity_sold for s in repo.get_sales_history(window_start, AS_OF, br, "MED-G4")) == pytest.approx(0.0)
    assert sum(b.unreserved_quantity for b in repo.get_batches("BR-1", "MED-G4")) == pytest.approx(5.0)
    assert sum(b.unreserved_quantity for b in repo.get_batches("BR-3", "MED-G4")) == pytest.approx(5.0)
    assert (repo.get_batches("BR-2", "MED-G4")[0].expiry_date - AS_OF).days == 40

    # MED-G5: Returns, cancelled sales, multi-row days, 8 stockout days -> 64 / 22
    g5_sales = repo.get_sales_history(window_start, AS_OF, "BR-1", "MED-G5")
    assert any(s.returned_quantity == pytest.approx(4.0) and s.cancelled_quantity == pytest.approx(2.0) for s in g5_sales)
    assert any(s.is_cancelled and s.quantity_sold == pytest.approx(15.0) for s in g5_sales)
    days_with_multiple_rows = sum(
        1 for d in {s.sale_date for s in g5_sales} if sum(1 for s in g5_sales if s.sale_date == d) > 1
    )
    assert days_with_multiple_rows == 20
    g5_valid_days, g5_stockout_days = _get_window_valid_and_stockout_days(repo, "BR-1", "MED-G5", AS_OF)
    assert len(g5_stockout_days) == 8
    assert len(g5_valid_days) == 22
    g5_net = sum(s.net_quantity_sold for s in g5_sales if s.sale_date in g5_valid_days)
    assert g5_net == pytest.approx(64.0)
    assert g5_net / len(g5_valid_days) == pytest.approx(64.0 / 22.0)

    # MED-G6: Sequential timely arrival check relative to projected stockout date
    on_hand_g6 = sum(b.unreserved_quantity for b in repo.get_batches("BR-1", "MED-G6"))
    assert on_hand_g6 == pytest.approx(8.0)
    add_g6 = 2.0
    inflows = [
        (t.expected_arrival_date, t.quantity)
        for t in repo.get_confirmed_transfers("BR-1", "MED-G6")
        if t.destination_branch_id == "BR-1"
    ] + [
        (p.expected_arrival_date, p.remaining_quantity)
        for p in repo.get_open_purchase_orders("BR-1", "MED-G6")
    ]
    assert len(inflows) == 3
    inflows.sort(key=lambda item: item[0])
    effective = on_hand_g6
    counted = 0
    for arrival_date, qty in inflows:
        projected_stockout_date = AS_OF + timedelta(days=effective / add_g6)
        if arrival_date is not None and arrival_date <= projected_stockout_date:
            effective += qty
            counted += 1
    assert counted == 2
    assert effective == pytest.approx(24.0)
    assert (add_g6 * target_days) - effective == pytest.approx(4.0)

    # Verify eval/ground_truth_demand.csv has all 45 branch-medicine pairs
    with (eval_dir / "ground_truth_demand.csv").open("r", encoding="utf-8", newline="") as fh:
        gt_rows = list(csv.DictReader(fh))
    assert len(gt_rows) == 45
