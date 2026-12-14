"""Deterministic read-only chatbot tools backed by the repository contract."""
from __future__ import annotations

from datetime import date, timedelta

from pharmacy_ai.agents.monitoring import generate_monitoring_alerts
from pharmacy_ai.algorithms.demand_average import calculate_demand_metrics
from pharmacy_ai.algorithms.surplus_deficit import calculate_surplus_deficit
from pharmacy_ai.config import PolicyConfig
from pharmacy_ai.contracts.pipeline import InventoryPipelineResult
from pharmacy_ai.data_access.data_quality_report import build_data_quality_summary
from pharmacy_ai.data_access.repository import InventoryReadRepository

from .contracts import (
    AlertListResult,
    BatchAvailability,
    BatchStatusItem,
    BatchStatusResult,
    BranchComparisonResult,
    BranchComparisonSnapshot,
    CriticalShortagesAndExpiryResult,
    DailyExecutiveSummaryResult,
    DataQualityResult,
    ExpiryRiskItem,
    InventoryStatusResult,
    OperationsAndQuarantineResult,
    RecommendationExplanation,
    SalesProfitResult,
    ShortageItem,
    StockValuationResult,
    TopMedicineSalesItem,
)


def _require_key(value: str, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"{name} must be a non-empty string")
    return value.strip()


def get_inventory_status(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    branch_id: str,
    medicine_id: str,
    as_of: date,
) -> InventoryStatusResult:
    """Read N2/N3 inventory status for one branch/medicine snapshot."""
    branch_id = _require_key(branch_id, "branch_id")
    medicine_id = _require_key(medicine_id, "medicine_id")
    demand = calculate_demand_metrics(branch_id, medicine_id, repo, config, as_of)
    stock = calculate_surplus_deficit(demand, repo, config, as_of)
    return InventoryStatusResult(
        branch_id=branch_id,
        medicine_id=medicine_id,
        as_of=as_of,
        demand=demand,
        stock=stock,
        snapshot_at=demand.snapshot_at,
        algorithm_version=demand.algorithm_version,
        calculation_trace=stock.calculation_trace,
        reason=stock.reason,
    )


def get_branch_alerts(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    branch_id: str,
    as_of: date,
    medicine_id: str | None = None,
) -> AlertListResult:
    """Read Agent 1 alerts for one branch, optionally scoped to one medicine."""
    branch_id = _require_key(branch_id, "branch_id")
    if medicine_id is not None:
        medicine_id = _require_key(medicine_id, "medicine_id")
    if medicine_id:
        med_ids = [medicine_id]
    else:
        tracked_fn = getattr(repo, "get_tracked_medicine_ids", None)
        if callable(tracked_fn):
            med_ids = sorted(tracked_fn(branch_id=branch_id))
        else:
            med_ids = [
                med.medicine_id
                for med in sorted(repo.get_medicines(), key=lambda item: item.medicine_id)
                if med.is_active
            ]
    demand_results = [
        calculate_demand_metrics(branch_id, mid, repo, config, as_of)
        for mid in med_ids
    ]
    n3_results = [calculate_surplus_deficit(result, repo, config, as_of) for result in demand_results]
    batches = repo.get_batches(branch_id=branch_id, medicine_id=medicine_id)
    alerts = generate_monitoring_alerts(demand_results, n3_results, batches, config, as_of)
    resolved_medicine = medicine_id or ("*" if not demand_results else demand_results[0].medicine_id)
    snapshot = demand_results[0].snapshot_at if demand_results else calculate_demand_metrics(branch_id, medicine_id or "UNKNOWN", repo, config, as_of).snapshot_at
    version = demand_results[0].algorithm_version if demand_results else config.algorithm_version
    return AlertListResult(
        branch_id=branch_id,
        medicine_id=resolved_medicine,
        as_of=as_of,
        alerts=alerts,
        snapshot_at=snapshot,
        algorithm_version=version,
        reason=f"Returned {len(alerts)} deterministic Agent 1 alert(s) from the read-only snapshot.",
    )


def get_batch_status(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    branch_id: str,
    medicine_id: str,
    as_of: date,
) -> BatchStatusResult:
    """Classify batches without reserving, transferring, or mutating them."""
    branch_id = _require_key(branch_id, "branch_id")
    medicine_id = _require_key(medicine_id, "medicine_id")
    transferable = set(config.batch_status_rules.transferable_statuses.value)
    items: list[BatchStatusItem] = []
    for batch in sorted(repo.get_batches(branch_id, medicine_id), key=lambda item: (item.expiry_date, item.batch_id)):
        days_left = (batch.expiry_date - as_of).days
        if batch.quantity <= 0:
            availability, reason = BatchAvailability.EMPTY, "Batch has no physical quantity."
        elif days_left <= 0:
            availability, reason = BatchAvailability.EXPIRED, "Batch is expired and cannot be transferred."
        elif batch.status not in transferable:
            availability, reason = BatchAvailability.UNAVAILABLE, f"Batch status {batch.status!r} is not transferable."
        elif batch.unreserved_quantity <= 0 and batch.reserved_quantity > 0:
            availability, reason = BatchAvailability.RESERVED, "All physical quantity is reserved."
        else:
            availability, reason = BatchAvailability.TRANSFERABLE, "Batch is available, unexpired, and has unreserved quantity."
        items.append(BatchStatusItem(batch_id=batch.batch_id, branch_id=batch.branch_id, medicine_id=batch.medicine_id, availability=availability, quantity=batch.quantity, unreserved_quantity=batch.unreserved_quantity, expiry_date=batch.expiry_date, days_until_expiry=days_left, status=batch.status, reason=reason))
    return BatchStatusResult(branch_id=branch_id, medicine_id=medicine_id, as_of=as_of, batches=items, algorithm_version=config.algorithm_version, reason=f"Classified {len(items)} batch(es) without changing repository state.")


def explain_recommendation(pipeline: InventoryPipelineResult) -> RecommendationExplanation:
    """Create a deterministic explanation; this function does not call an LLM."""
    decision = pipeline.decision
    validation = pipeline.validation
    rec = decision.recommendation
    if rec is None:
        text = f"Decision {decision.status.value}: no executable recommendation was created. {decision.reason}"
    else:
        sources = ", ".join(f"{item.branch_id}/{item.batch_id}={item.quantity:g}" for item in rec.proposed_sources) or "none"
        text = (f"Decision {decision.status.value}: requested {rec.requested_quantity:g} unit(s), "
                f"sources [{sources}], uncovered {rec.uncovered_quantity:g}. "
                f"Validation {validation.status.value}. {validation.reason}")
    return RecommendationExplanation(decision_id=decision.decision_id, branch_id=decision.branch_id, medicine_id=decision.medicine_id, status=decision.status.value, validation_status=validation.status.value, text=text, snapshot_at=pipeline.snapshot_at, algorithm_version=pipeline.algorithm_version, violations=validation.violations)


def get_data_quality_summary(repo: InventoryReadRepository, as_of: date) -> DataQualityResult:
    """Return the existing read-only data-quality summary as JSON-compatible data."""
    summary = build_data_quality_summary(repo, as_of)
    return DataQualityResult(as_of=as_of, summary=summary.model_dump(mode="json"), reason="Returned a read-only data-quality summary; no operational data was changed.")


def _optional_branch_id(branch_id: str | None) -> str | None:
    if branch_id is None:
        return None
    stripped = str(branch_id).strip()
    return stripped if stripped else None


def get_sales_and_profit_summary(
    repo: InventoryReadRepository,
    as_of: date,
    *,
    branch_id: str | None = None,
    medicine_id: str | None = None,
    start_date: date | None = None,
    end_date: date | None = None,
    days: int = 1,
    top_limit: int = 5,
) -> SalesProfitResult:
    """Read-only sales, cost, gross profit, and top-selling medicines over a date range or `days`."""
    if days < 1:
        raise ValueError("days must be >= 1")
    scoped = _optional_branch_id(branch_id)
    scoped_med = _optional_branch_id(medicine_id)
    eff_end = end_date or as_of
    eff_start = start_date or (eff_end - timedelta(days=days - 1))
    eff_days = max(1, (eff_end - eff_start).days + 1)

    metrics_fn = getattr(repo, "get_sales_profit_metrics", None)
    if callable(metrics_fn):
        m = metrics_fn(eff_start, eff_end, branch_id=scoped, medicine_id=scoped_med, top_limit=top_limit)
        top_items = [TopMedicineSalesItem(**item) for item in m.get("top_medicines", [])]
        return SalesProfitResult(
            branch_id=scoped,
            start_date=eff_start,
            end_date=eff_end,
            days=eff_days,
            order_count=int(m.get("order_count", 0)),
            units_sold=float(m.get("units_sold", 0.0)),
            revenue=float(m.get("revenue", 0.0)),
            cost=float(m.get("cost", 0.0)),
            gross_profit=float(m.get("gross_profit", 0.0)),
            profit_margin_pct=float(m.get("profit_margin_pct", 0.0)),
            top_medicines=top_items,
            reason=f"Aggregated {eff_days}-day sales and gross profit from live read-only sales records.",
        )

    sales = repo.get_sales_history(start_date=eff_start, end_date=eff_end, branch_id=scoped, medicine_id=scoped_med)
    meds = {m.medicine_id: m.name for m in repo.get_medicines()}
    units_by_med: dict[str, float] = {}
    total_units = 0.0
    for s in sales:
        net = s.net_quantity_sold
        total_units += net
        units_by_med[s.medicine_id] = units_by_med.get(s.medicine_id, 0.0) + net
    top_items = [
        TopMedicineSalesItem(
            medicine_id=mid,
            medicine_name=meds.get(mid, mid),
            units_sold=round(qty, 2),
            revenue=0.0,
            profit=0.0,
        )
        for mid, qty in sorted(units_by_med.items(), key=lambda kv: (-kv[1], kv[0]))[:top_limit]
    ]
    return SalesProfitResult(
        branch_id=scoped,
        start_date=eff_start,
        end_date=eff_end,
        days=eff_days,
        order_count=len({s.sale_id for s in sales}),
        units_sold=round(total_units, 2),
        revenue=0.0,
        cost=0.0,
        gross_profit=0.0,
        profit_margin_pct=0.0,
        top_medicines=top_items,
        reason=f"Aggregated {eff_days}-day unit sales from read-only repository (pricing columns unavailable in non-SQL repo).",
    )


def get_stock_valuation(
    repo: InventoryReadRepository,
    as_of: date,
    *,
    branch_id: str | None = None,
) -> StockValuationResult:
    """Read-only inventory valuation at purchase cost and retail price."""
    scoped = _optional_branch_id(branch_id)
    val_fn = getattr(repo, "get_stock_valuation_metrics", None)
    if callable(val_fn):
        v = val_fn(as_of, branch_id=scoped)
        return StockValuationResult(
            branch_id=scoped,
            as_of=as_of,
            **v,
            reason="Calculated read-only stock valuation from live inventory and batch prices.",
        )

    batches = repo.get_batches(branch_id=scoped)
    total_units = usable_units = expired_units = quarantined_units = 0.0
    for b in batches:
        if b.quantity <= 0:
            continue
        total_units += b.quantity
        if b.expiry_date <= as_of or b.status == "EXPIRED":
            expired_units += b.quantity
        elif b.status == "QUARANTINED":
            quarantined_units += b.quantity
        else:
            usable_units += b.quantity
    return StockValuationResult(
        branch_id=scoped,
        as_of=as_of,
        total_units=round(total_units, 2),
        usable_units=round(usable_units, 2),
        expired_units=round(expired_units, 2),
        quarantined_units=round(quarantined_units, 2),
        total_cost_value=0.0,
        usable_cost_value=0.0,
        at_risk_cost_value=0.0,
        total_retail_value=0.0,
        reason="Calculated read-only stock unit counts (price columns unavailable in non-SQL repo).",
    )


def get_critical_shortages_and_expiry(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    *,
    branch_id: str | None = None,
    near_expiry_days: int = 30,
    limit: int = 25,
) -> CriticalShortagesAndExpiryResult:
    """Read-only critical shortages (prioritized by criticality & deficit) and expiring/expired batches."""
    scoped = _optional_branch_id(branch_id)
    branches = [b for b in repo.get_branches() if b.is_active and (scoped is None or b.branch_id == scoped)]
    meds = {m.medicine_id: m for m in repo.get_medicines() if m.is_active}
    crit_fn = getattr(repo, "get_medicine_criticality_map", None)
    crit_map: dict[str, int] = crit_fn() if callable(crit_fn) else {}

    tracked_fn = getattr(repo, "get_tracked_medicine_ids", None)
    shortages: list[ShortageItem] = []
    for br in branches:
        if callable(tracked_fn):
            candidate_ids = sorted(tracked_fn(branch_id=br.branch_id))
            med_pairs = [(mid, meds[mid]) for mid in candidate_ids if mid in meds]
        else:
            med_pairs = list(meds.items())
        for mid, med in med_pairs:
            demand = calculate_demand_metrics(br.branch_id, mid, repo, config, as_of)
            stock = calculate_surplus_deficit(demand, repo, config, as_of)
            is_stockout = demand.available_stock <= 0 or stock.base_available_stock <= 0
            deficit = float(stock.deficit or 0.0)
            if deficit > 0 or is_stockout:
                shortages.append(
                    ShortageItem(
                        branch_id=br.branch_id,
                        medicine_id=mid,
                        medicine_name=med.name,
                        criticality=crit_map.get(mid, 1),
                        available_stock=round(stock.effective_available_stock, 2),
                        target_stock=round(float(stock.target_stock or 0.0), 2),
                        deficit=round(deficit, 2),
                        is_stockout=is_stockout,
                    )
                )
    shortages.sort(key=lambda s: (-s.criticality, -int(s.is_stockout), -s.deficit, s.branch_id, s.medicine_id))

    expiring: list[ExpiryRiskItem] = []
    for batch in repo.get_batches(branch_id=scoped):
        if batch.quantity <= 0:
            continue
        days_left = (batch.expiry_date - as_of).days
        if days_left <= near_expiry_days:
            med_obj = meds.get(batch.medicine_id)
            expiring.append(
                ExpiryRiskItem(
                    branch_id=batch.branch_id,
                    medicine_id=batch.medicine_id,
                    medicine_name=med_obj.name if med_obj else batch.medicine_id,
                    batch_id=batch.batch_id,
                    batch_number=batch.batch_number,
                    quantity=round(batch.quantity, 2),
                    expiry_date=batch.expiry_date,
                    days_until_expiry=days_left,
                    is_expired=days_left <= 0,
                )
            )
    expiring.sort(key=lambda e: (e.days_until_expiry, -e.quantity, e.branch_id))

    return CriticalShortagesAndExpiryResult(
        branch_id=scoped,
        as_of=as_of,
        near_expiry_days=near_expiry_days,
        shortages=shortages[:limit],
        expiring_batches=expiring[:limit],
        reason=f"Found {len(shortages)} shortage(s) and {len(expiring)} expired/near-expiry batch(es) within {near_expiry_days} days.",
    )


def compare_branches(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    branch_a_id: str,
    branch_b_id: str,
    *,
    days: int = 30,
) -> BranchComparisonResult:
    """Compare two branches side-by-side on sales, profit, valuation, shortages, and expiry risk."""
    a_id = _require_key(branch_a_id, "branch_a_id")
    b_id = _require_key(branch_b_id, "branch_b_id")
    if a_id == b_id:
        raise ValueError("branch_a_id and branch_b_id must be different")
    branch_names = {b.branch_id: b.name for b in repo.get_branches()}

    def _snapshot(bid: str) -> BranchComparisonSnapshot:
        sales = get_sales_and_profit_summary(repo, as_of, branch_id=bid, days=days)
        val = get_stock_valuation(repo, as_of, branch_id=bid)
        risks = get_critical_shortages_and_expiry(repo, config, as_of, branch_id=bid, limit=500)
        return BranchComparisonSnapshot(
            branch_id=bid,
            branch_name=branch_names.get(bid, f"Branch {bid}"),
            revenue=sales.revenue,
            gross_profit=sales.gross_profit,
            units_sold=sales.units_sold,
            total_stock_units=val.total_units,
            total_cost_value=val.total_cost_value,
            shortages_count=len(risks.shortages),
            near_expiry_count=len(risks.expiring_batches),
        )

    snap_a = _snapshot(a_id)
    snap_b = _snapshot(b_id)
    return BranchComparisonResult(
        days=days,
        as_of=as_of,
        branch_a=snap_a,
        branch_b=snap_b,
        reason=f"Compared {snap_a.branch_name} vs {snap_b.branch_name} over {days} day(s).",
    )


def get_operations_and_quarantine_status(
    repo: InventoryReadRepository,
    as_of: date,
    *,
    branch_id: str | None = None,
    limit: int = 20,
) -> OperationsAndQuarantineResult:
    """Read-only status of confirmed/in-transit transfers, open POs, and M8/removal_date quarantine stock."""
    scoped = _optional_branch_id(branch_id)
    transfers = repo.get_confirmed_transfers(branch_id=scoped)
    orders = repo.get_open_purchase_orders(branch_id=scoped)

    quarantine_fn = getattr(repo, "get_quarantine_locations_stock", None)
    m8_quarantine: list[dict[str, object]] = quarantine_fn(branch_id=scoped) if callable(quarantine_fn) else []

    quarantined_batches = [
        b for b in repo.get_batches(branch_id=scoped)
        if b.quantity > 0 and b.status == "QUARANTINED"
    ]
    quarantine_items = list(m8_quarantine)
    if not quarantine_items and quarantined_batches:
        meds = {m.medicine_id: m.name for m in repo.get_medicines()}
        for b in quarantined_batches:
            quarantine_items.append({
                "branch_id": b.branch_id,
                "medicine_id": b.medicine_id,
                "medicine_name": meds.get(b.medicine_id, b.medicine_id),
                "batch_number": b.batch_number,
                "expiry_date": b.expiry_date.isoformat(),
                "quantity": round(b.quantity, 2),
                "location_type": "removal_date_quarantine",
            })

    q_units = sum(float(item.get("quantity", 0.0)) for item in quarantine_items)
    return OperationsAndQuarantineResult(
        branch_id=scoped,
        as_of=as_of,
        pending_transfers_count=len(transfers),
        pending_transfers_units=round(sum(t.quantity for t in transfers), 2),
        open_purchase_orders_count=len(orders),
        open_purchase_orders_units=round(sum(o.remaining_quantity for o in orders), 2),
        quarantined_batches_count=len(quarantine_items),
        quarantined_units=round(q_units, 2),
        transfers=[t.model_dump(mode="json") for t in transfers[:limit]],
        purchase_orders=[o.model_dump(mode="json") for o in orders[:limit]],
        quarantine_items=quarantine_items[:limit],
        reason="Returned read-only transfers, open purchase orders, and M8 quarantine summary.",
    )


def get_daily_executive_summary(
    repo: InventoryReadRepository,
    config: PolicyConfig,
    as_of: date,
    *,
    branch_id: str | None = None,
) -> DailyExecutiveSummaryResult:
    """Read-only executive snapshot combining today's sales, valuation, shortages, expiry, and M8 operations."""
    scoped = _optional_branch_id(branch_id)
    today_sales = get_sales_and_profit_summary(repo, as_of, branch_id=scoped, days=1)
    valuation = get_stock_valuation(repo, as_of, branch_id=scoped)
    risks = get_critical_shortages_and_expiry(repo, config, as_of, branch_id=scoped, limit=500)
    ops = get_operations_and_quarantine_status(repo, as_of, branch_id=scoped, limit=20)
    expired_count = sum(1 for e in risks.expiring_batches if e.is_expired)
    near_count = sum(1 for e in risks.expiring_batches if not e.is_expired)
    stockout_count = sum(1 for s in risks.shortages if s.is_stockout)
    return DailyExecutiveSummaryResult(
        branch_id=scoped,
        as_of=as_of,
        today_sales=today_sales,
        valuation=valuation,
        critical_shortages_count=len(risks.shortages),
        stockout_count=stockout_count,
        near_expiry_count=near_count,
        expired_count=expired_count,
        pending_transfers_count=ops.pending_transfers_count,
        open_purchase_orders_count=ops.open_purchase_orders_count,
        quarantined_units=ops.quarantined_units,
        reason="Compiled daily read-only executive summary across M1-M8.",
    )
