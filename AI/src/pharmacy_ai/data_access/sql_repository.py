"""Read-only repository over the team's MySQL schema (backend/database/schema.sql).

Maps the central database to the domain models used by N2-N7 and the agents:

* branches / medicines / batches+inventory / sales+sale_items / stock_movements / transfers / purchases.
* IDs are strings in the AI models; the database uses integers (converted both ways at the edges).
* A DB `batches` row is global (medicine + batch number) while stock is per branch (`inventory`).
  The AI models need a branch-specific batch, so `InventoryBatch.batch_id` is the `inventory_id`.
* Only SELECT statements are issued. Use a database account that has SELECT privileges only.

Interim mappings (each is a TODO for the team to confirm — see docs/INTEGRATION.md):
* batch `status`: derived from expiry (`AVAILABLE` / `EXPIRED`); the schema has no status column.
* `balance_after`: rebuilt by replaying `stock_movements` backwards from current inventory.
* adjustment direction: stock_movements stores |delta|; the sign is read from the note prefix.
* transfers/POs have no expected arrival date and suppliers no MOQ: left as None (never invented).
"""
from __future__ import annotations

import os
import threading
import time as _time
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Any, Callable, Sequence

from .models import (
    Branch,
    BranchOrderpoint,
    ConfirmedTransfer,
    InventoryBatch,
    InventoryTransaction,
    Medicine,
    OpenPurchaseOrder,
    SaleRecord,
)

DEFAULT_CONFIRMED_TRANSFER_STATUSES = ("approved", "in_transit")
OPEN_PURCHASE_STATUSES = ("approved", "ordered", "partially_received")
_SIGN = {
    "opening_stock": 1,
    "purchase": 1,
    "transfer_in": 1,
    "return": 1,
    "adjustment_in": 1,
    "transfer_out": -1,
    "sale": -1,
    "scrap": -1,
    "supplier_return": -1,
    "adjustment_out": -1,
    "expired": -1,
    "damage": -1,
    "write_off": -1,
    "disposal": -1,
}


def connect_from_env() -> Any:
    """Open a MySQL connection using the same DB_* variables as the backend (needs `pip install pymysql`)."""
    import pymysql  # optional dependency, imported lazily

    return pymysql.connect(
        host=os.environ.get("DB_HOST", "localhost"),
        port=int(os.environ.get("DB_PORT", "3306")),
        user=os.environ["DB_USER"],
        password=os.environ.get("DB_PASSWORD", ""),
        database=os.environ["DB_NAME"],
        charset="utf8mb4",
        autocommit=True,
        connect_timeout=5,
        read_timeout=15,
        write_timeout=15,
    )


def _s(value: Any) -> str | None:
    return None if value is None else str(value)


def _as_datetime(value: Any) -> datetime:
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return datetime.combine(value, time.min)
    return datetime.fromisoformat(str(value).replace(" ", "T"))


def _as_date(value: Any) -> date:
    return _as_datetime(value).date()


_MEDICINES_PROCESS_CACHE_LOCK = threading.Lock()
_MEDICINES_PROCESS_CACHE: dict[str, tuple[float, list[Medicine]]] = {}
_MEDICINES_CACHE_TTL_SECONDS = 300.0


def _default_movements_lookback_days() -> int:
    try:
        return max(30, int(os.getenv("AI_MOVEMENTS_LOOKBACK_DAYS", "120") or "120"))
    except ValueError:
        return 120


class SqlInventoryRepository:
    """`InventoryReadRepository` implementation over a DB-API connection (MySQL in production)."""

    def __init__(self, connection: Any, *, paramstyle: str = "format", status_date: date | None = None) -> None:
        # "format" -> %s (pymysql / mysql-connector); "qmark" -> ? (sqlite3, used in tests).
        self._conn = connection
        self._ph = "%s" if paramstyle == "format" else "?"
        self._status_date = status_date  # reference day for the derived batch status (default: today)
        # Per-request read-only snapshot caches (eliminates thousands of redundant round-trips in agent/chatbot loops)
        self._branches_cache: list[Branch] | None = None
        self._medicines_cache: list[Medicine] | None = None
        self._orderpoints_cache: list[BranchOrderpoint] | None = None
        self._batches_cache: list[InventoryBatch] | None = None
        self._sales_cache: dict[tuple[date | None, date | None], list[SaleRecord]] = {}
        self._tx_cache: dict[str, list[InventoryTransaction]] = {}
        self._transfers_cache: dict[tuple[str, ...], list[ConfirmedTransfer]] = {}
        self._pos_cache: list[OpenPurchaseOrder] | None = None

    # ---- low-level -------------------------------------------------------------
    def _query(self, sql: str, params: Sequence[Any] = ()) -> list[dict[str, Any]]:
        sql = sql.replace("%s", self._ph)
        cur = self._conn.cursor()
        try:
            cur.execute(sql, tuple(params))
            columns = [c[0] for c in cur.description]
            return [dict(zip(columns, row)) for row in cur.fetchall()]
        finally:
            cur.close()

    @staticmethod
    def _int_or_none(value: str | None) -> int | None:
        if value is None:
            return None
        try:
            return int(value)
        except ValueError:
            return -1  # an id that can never match, so the filter returns nothing

    # ---- master data -----------------------------------------------------------
    def get_branches(self) -> list[Branch]:
        if self._branches_cache is None:
            rows = self._query("SELECT branch_id, branch_name, is_active FROM branches ORDER BY branch_id")
            self._branches_cache = [
                Branch(branch_id=str(r["branch_id"]), name=r["branch_name"], is_active=bool(r["is_active"]))
                for r in rows
            ]
        return list(self._branches_cache)

    def get_medicines(self) -> list[Medicine]:
        if self._medicines_cache is None:
            cache_key = None
            if self._ph == "%s":
                cache_key = f"{getattr(self._conn, 'host', '')}:{getattr(self._conn, 'db', '')}"
                with _MEDICINES_PROCESS_CACHE_LOCK:
                    hit = _MEDICINES_PROCESS_CACHE.get(cache_key)
                    if hit is not None and (_time.monotonic() - hit[0]) < _MEDICINES_CACHE_TTL_SECONDS:
                        self._medicines_cache = hit[1]
            if self._medicines_cache is None:
                try:
                    rows = self._query(
                        "SELECT medicine_id, medicine_name, barcode, unit, criticality, is_controlled, is_active "
                        "FROM medicines ORDER BY medicine_id"
                    )
                except Exception:
                    try:
                        rows = self._query(
                            "SELECT medicine_id, medicine_name, barcode, unit, criticality, is_active "
                            "FROM medicines ORDER BY medicine_id"
                        )
                    except Exception:
                        rows = self._query(
                            "SELECT medicine_id, medicine_name, barcode, unit, is_active "
                            "FROM medicines ORDER BY medicine_id"
                        )
                loaded = [
                    Medicine(
                        medicine_id=str(r["medicine_id"]),
                        name=r["medicine_name"],
                        code=r["barcode"],
                        base_unit=r["unit"] or "unit",
                        pack_size=1,
                        criticality=min(3, max(1, int(r.get("criticality") or 1))),
                        is_controlled=bool(r.get("is_controlled") or False),
                        is_active=bool(r["is_active"]),
                    )
                    for r in rows
                ]
                self._medicines_cache = loaded
                if cache_key is not None:
                    with _MEDICINES_PROCESS_CACHE_LOCK:
                        _MEDICINES_PROCESS_CACHE[cache_key] = (_time.monotonic(), loaded)
        return list(self._medicines_cache)

    def get_branch_orderpoints(
        self,
        branch_id: str | None = None,
        medicine_id: str | None = None,
    ) -> list[BranchOrderpoint]:
        if self._orderpoints_cache is None:
            try:
                rows = self._query(
                    "SELECT branch_id, medicine_id, min_quantity, max_quantity, order_multiple, lead_time_days, is_active "
                    "FROM branch_orderpoints WHERE is_active = TRUE ORDER BY branch_id, medicine_id",
                    (),
                )
                self._orderpoints_cache = [
                    BranchOrderpoint(
                        branch_id=str(r["branch_id"]),
                        medicine_id=str(r["medicine_id"]),
                        min_quantity=max(0, int(r["min_quantity"] or 0)),
                        max_quantity=max(0, int(r["max_quantity"] or 0)),
                        order_multiple=max(1, int(r["order_multiple"] or 1)),
                        lead_time_days=max(0, int(r["lead_time_days"] or 3)),
                        is_active=bool(r["is_active"]),
                    )
                    for r in rows
                ]
            except Exception:
                self._orderpoints_cache = []
        return [
            op for op in self._orderpoints_cache
            if (branch_id is None or op.branch_id == str(branch_id))
            and (medicine_id is None or op.medicine_id == str(medicine_id))
        ]

    # ---- stock -----------------------------------------------------------------
    def get_batches(self, branch_id: str | None = None, medicine_id: str | None = None) -> list[InventoryBatch]:
        if self._batches_cache is None:
            try:
                rows = self._query(
                    "SELECT i.inventory_id, i.branch_id, b.batch_id, b.medicine_id, b.batch_number, b.expiry_date, "
                    "b.removal_date, m.removal_days_before_expiry, i.quantity, i.reserved_quantity, b.created_at "
                    "FROM inventory i JOIN batches b ON b.batch_id = i.batch_id "
                    "JOIN medicines m ON m.medicine_id = b.medicine_id "
                    "ORDER BY i.branch_id, b.medicine_id, b.expiry_date, i.inventory_id",
                    (),
                )
            except Exception:
                rows = self._query(
                    "SELECT i.inventory_id, i.branch_id, b.batch_id, b.medicine_id, b.batch_number, b.expiry_date, "
                    "i.quantity, i.reserved_quantity, b.created_at "
                    "FROM inventory i JOIN batches b ON b.batch_id = i.batch_id "
                    "ORDER BY i.branch_id, b.medicine_id, b.expiry_date, i.inventory_id",
                    (),
                )

            # M8: Exclude units stored in quarantine / non-sellable sub-locations
            quarantine_by_branch_batch: dict[tuple[str, str], float] = {}
            try:
                q_rows = self._query(
                    "SELECT ils.branch_id, ils.batch_id, COALESCE(SUM(ils.quantity), 0) AS q_qty "
                    "FROM inventory_location_stock ils "
                    "JOIN branch_locations bl ON bl.location_id = ils.location_id AND bl.branch_id = ils.branch_id "
                    "WHERE ils.quantity > 0 AND (bl.location_type = 'quarantine' OR bl.is_sellable = FALSE) "
                    "GROUP BY ils.branch_id, ils.batch_id",
                    (),
                )
                quarantine_by_branch_batch = {
                    (str(qr["branch_id"]), str(qr["batch_id"])): float(qr["q_qty"] or 0.0)
                    for qr in q_rows
                }
            except Exception:
                quarantine_by_branch_batch = {}

            today = self._status_date or date.today()
            out: list[InventoryBatch] = []
            for r in rows:
                expiry = _as_date(r["expiry_date"])
                rem_date_raw = r.get("removal_date")
                rem_days = int(r.get("removal_days_before_expiry") or 0)
                eff_removal = _as_date(rem_date_raw) if rem_date_raw is not None else (
                    expiry - timedelta(days=rem_days) if rem_days > 0 else None
                )
                raw_qty = max(0.0, float(r["quantity"] or 0.0))
                m8_q_qty = quarantine_by_branch_batch.get((str(r["branch_id"]), str(r["batch_id"])), 0.0)
                qty = max(0.0, raw_qty - m8_q_qty)
                reserved = min(max(0.0, float(r["reserved_quantity"] or 0.0)), qty)
                if expiry <= today:
                    batch_status = "EXPIRED"
                elif (eff_removal is not None and eff_removal <= today) or (raw_qty > 0 and qty <= 0):
                    batch_status = "QUARANTINED"
                else:
                    batch_status = "AVAILABLE"
                out.append(InventoryBatch(
                    batch_id=str(r["inventory_id"]), branch_id=str(r["branch_id"]), medicine_id=str(r["medicine_id"]),
                    batch_number=str(r["batch_number"]), quantity=qty, reserved_quantity=reserved, expiry_date=expiry,
                    status=batch_status,
                    received_at=_as_datetime(r["created_at"]) if r["created_at"] is not None else None,
                ))
            self._batches_cache = out

        return [
            b for b in self._batches_cache
            if (branch_id is None or b.branch_id == str(branch_id))
            and (medicine_id is None or b.medicine_id == str(medicine_id))
        ]

    # ---- sales -----------------------------------------------------------------
    def get_sales_history(self, start_date: date | None = None, end_date: date | None = None,
                          branch_id: str | None = None, medicine_id: str | None = None) -> list[SaleRecord]:
        cache_key = (start_date, end_date)
        if cache_key not in self._sales_cache:
            where, params = ["1=1"], []
            if start_date is not None:
                where.append("s.created_at >= %s"); params.append(f"{start_date.isoformat()} 00:00:00")
            if end_date is not None:
                where.append("s.created_at < %s"); params.append(f"{(end_date + timedelta(days=1)).isoformat()} 00:00:00")
            rows = self._query(
                "SELECT si.sale_item_id, s.branch_id, b.medicine_id, s.created_at, si.quantity "
                "FROM sale_items si JOIN sales s ON s.sale_id = si.sale_id JOIN batches b ON b.batch_id = si.batch_id "
                f"WHERE {' AND '.join(where)} ORDER BY s.created_at, si.sale_item_id",
                params,
            )
            self._sales_cache[cache_key] = [
                SaleRecord(
                    sale_id=str(r["sale_item_id"]),
                    branch_id=str(r["branch_id"]),
                    medicine_id=str(r["medicine_id"]),
                    sale_date=_as_date(r["created_at"]),
                    quantity_sold=float(r["quantity"]),
                )
                for r in rows
            ]
        return [
            s for s in self._sales_cache[cache_key]
            if (branch_id is None or s.branch_id == str(branch_id))
            and (medicine_id is None or s.medicine_id == str(medicine_id))
        ]

    # ---- ledger ----------------------------------------------------------------
    def get_inventory_transactions(self, start_at: datetime | None = None, end_at: datetime | None = None,
                                   branch_id: str | None = None, medicine_id: str | None = None) -> list[InventoryTransaction]:
        start_naive = start_at.replace(tzinfo=None) if start_at is not None else None
        end_naive = end_at.replace(tzinfo=None) if end_at is not None else None
        anchor_date = end_naive.date() if end_naive is not None else (self._status_date or date.today())
        lookback_cutoff_date = anchor_date - timedelta(days=_default_movements_lookback_days())
        if start_naive is not None and start_naive.date() < lookback_cutoff_date:
            lookback_cutoff_date = start_naive.date()
        cutoff_str = f"{lookback_cutoff_date.isoformat()} 00:00:00"

        if cutoff_str not in self._tx_cache:
            moves = self._query(
                "SELECT sm.movement_id, sm.branch_id, b.medicine_id, sm.batch_id, sm.movement_type, sm.quantity, "
                "sm.reference_id, sm.notes, sm.created_at FROM stock_movements sm JOIN batches b ON b.batch_id = sm.batch_id "
                "WHERE sm.created_at >= %s "
                "ORDER BY sm.created_at, sm.movement_id",
                (cutoff_str,),
            )
            stock = self._query(
                "SELECT i.branch_id, b.medicine_id, SUM(i.quantity) AS qty FROM inventory i "
                "JOIN batches b ON b.batch_id = i.batch_id GROUP BY i.branch_id, b.medicine_id",
                (),
            )
            current = {(str(r["branch_id"]), str(r["medicine_id"])): float(r["qty"] or 0) for r in stock}
            groups: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
            for m in moves:
                groups[(str(m["branch_id"]), str(m["medicine_id"]))].append(m)

            all_txs: list[InventoryTransaction] = []
            for key, items in groups.items():
                balance = current.get(key, 0.0)
                for m in reversed(items):
                    kind = str(m["movement_type"])
                    if kind == "adjustment":
                        sign = -1 if str(m["notes"] or "").lstrip().startswith("-") else 1
                    else:
                        sign = _SIGN.get(kind, 1)
                    delta = sign * float(m["quantity"])
                    at = _as_datetime(m["created_at"])
                    all_txs.append(InventoryTransaction(
                        transaction_id=str(m["movement_id"]), branch_id=key[0], medicine_id=key[1], batch_id=_s(m["batch_id"]),
                        transaction_at=at, transaction_type=kind.upper(), quantity_delta=delta,
                        balance_after=max(0.0, balance), balance_scope="BRANCH_MEDICINE", reference_id=_s(m["reference_id"]),
                    ))
                    balance -= delta
            self._tx_cache[cutoff_str] = sorted(all_txs, key=lambda t: (t.transaction_at, int(t.transaction_id)))

        return [
            t for t in self._tx_cache[cutoff_str]
            if (branch_id is None or t.branch_id == str(branch_id))
            and (medicine_id is None or t.medicine_id == str(medicine_id))
            and (start_naive is None or t.transaction_at >= start_naive)
            and (end_naive is None or t.transaction_at <= end_naive)
        ]

    # ---- transfers / purchase orders ------------------------------------------
    def get_confirmed_transfers(self, branch_id: str | None = None, medicine_id: str | None = None,
                                statuses: Sequence[str] | None = None) -> list[ConfirmedTransfer]:
        allowed = tuple(s.lower() for s in (statuses if statuses is not None else DEFAULT_CONFIRMED_TRANSFER_STATUSES))
        if not allowed:
            return []
        if allowed not in self._transfers_cache:
            rows = self._query(
                "SELECT ti.transfer_item_id, t.transfer_id, t.source_branch_id, t.destination_branch_id, b.medicine_id, "
                "ti.batch_id, ti.quantity, t.status, t.requested_at, i.inventory_id "
                "FROM transfer_items ti JOIN transfers t ON t.transfer_id = ti.transfer_id JOIN batches b ON b.batch_id = ti.batch_id "
                "LEFT JOIN inventory i ON i.batch_id = ti.batch_id AND i.branch_id = t.source_branch_id "
                f"WHERE t.status IN ({', '.join(['%s'] * len(allowed))}) ORDER BY t.transfer_id, ti.transfer_item_id",
                list(allowed),
            )
            today = self._status_date or date.today()
            self._transfers_cache[allowed] = [
                ConfirmedTransfer(
                    transfer_id=f"{r['transfer_id']}-{r['transfer_item_id']}", source_branch_id=str(r["source_branch_id"]),
                    destination_branch_id=str(r["destination_branch_id"]), medicine_id=str(r["medicine_id"]),
                    batch_id=_s(r["inventory_id"]),
                    quantity=float(r["quantity"]), status=str(r["status"]).upper(),
                    expected_arrival_date=max(today, (_as_date(r["requested_at"]) if r["requested_at"] is not None else today) + timedelta(days=2)),
                    created_at=_as_datetime(r["requested_at"]) if r["requested_at"] is not None else None,
                ) for r in rows
            ]
        return [
            t for t in self._transfers_cache[allowed]
            if (branch_id is None or t.source_branch_id == str(branch_id) or t.destination_branch_id == str(branch_id))
            and (medicine_id is None or t.medicine_id == str(medicine_id))
        ]

    def get_open_purchase_orders(self, branch_id: str | None = None, medicine_id: str | None = None) -> list[OpenPurchaseOrder]:
        if self._pos_cache is None:
            rows = self._query(
                "SELECT pi.purchase_item_id, p.purchase_id, p.branch_id, pi.medicine_id, pi.quantity, pi.received_quantity, p.status "
                "FROM purchase_items pi JOIN purchases p ON p.purchase_id = pi.purchase_id "
                f"WHERE p.status IN ({', '.join(['%s'] * len(OPEN_PURCHASE_STATUSES))}) ORDER BY p.purchase_id, pi.purchase_item_id",
                list(OPEN_PURCHASE_STATUSES),
            )
            today = self._status_date or date.today()
            default_po_eta = today + timedelta(days=3)
            self._pos_cache = [
                OpenPurchaseOrder(
                    purchase_order_id=f"{r['purchase_id']}-{r['purchase_item_id']}",
                    branch_id=str(r["branch_id"]),
                    medicine_id=str(r["medicine_id"]),
                    ordered_quantity=float(r["quantity"]),
                    received_quantity=min(float(r["received_quantity"] or 0.0), float(r["quantity"])),
                    status=str(r["status"]).upper(),
                    expected_arrival_date=default_po_eta,
                    supplier_moq=None,
                    supplier_pack_size=None,
                )
                for r in rows if float(r["quantity"]) > 0
            ]
        return [
            po for po in self._pos_cache
            if (branch_id is None or po.branch_id == str(branch_id))
            and (medicine_id is None or po.medicine_id == str(medicine_id))
        ]

    # ---- M1-M8 analytics & quarantine read-only helpers -----------------------
    def get_medicine_criticality_map(self) -> dict[str, int]:
        try:
            rows = self._query("SELECT medicine_id, criticality FROM medicines")
            return {str(r["medicine_id"]): int(r["criticality"] or 1) for r in rows}
        except Exception:
            return {}

    def get_sales_profit_metrics(
        self,
        start_date: date,
        end_date: date,
        branch_id: str | None = None,
        medicine_id: str | None = None,
        top_limit: int = 5,
    ) -> dict[str, Any]:
        where = ["s.created_at >= %s", "s.created_at < %s"]
        params: list[Any] = [
            f"{start_date.isoformat()} 00:00:00",
            f"{(end_date + timedelta(days=1)).isoformat()} 00:00:00",
        ]
        if branch_id is not None:
            where.append("s.branch_id = %s")
            params.append(self._int_or_none(branch_id))
        if medicine_id is not None:
            where.append("b.medicine_id = %s")
            params.append(self._int_or_none(medicine_id))
        where_sql = " AND ".join(where)

        totals_rows = self._query(
            "SELECT COUNT(DISTINCT s.sale_id) AS order_count, "
            "COALESCE(SUM(si.quantity), 0) AS units_sold, "
            "COALESCE(SUM(si.line_total), 0) AS revenue, "
            "COALESCE(SUM(si.quantity * b.purchase_price), 0) AS cost "
            "FROM sales s "
            "JOIN sale_items si ON si.sale_id = s.sale_id "
            "JOIN batches b ON b.batch_id = si.batch_id "
            f"WHERE {where_sql}",
            params,
        )
        t = totals_rows[0] if totals_rows else {}
        revenue = float(t.get("revenue") or 0.0)
        cost = float(t.get("cost") or 0.0)
        gross_profit = revenue - cost
        margin_pct = (gross_profit / revenue * 100.0) if revenue > 0 else 0.0

        top_rows = self._query(
            "SELECT b.medicine_id, m.medicine_name, "
            "COALESCE(SUM(si.quantity), 0) AS units_sold, "
            "COALESCE(SUM(si.line_total), 0) AS revenue, "
            "COALESCE(SUM(si.line_total - (si.quantity * b.purchase_price)), 0) AS profit "
            "FROM sales s "
            "JOIN sale_items si ON si.sale_id = s.sale_id "
            "JOIN batches b ON b.batch_id = si.batch_id "
            "JOIN medicines m ON m.medicine_id = b.medicine_id "
            f"WHERE {where_sql} "
            "GROUP BY b.medicine_id, m.medicine_name "
            "ORDER BY revenue DESC, units_sold DESC "
            f"LIMIT {int(max(1, top_limit))}",
            params,
        )
        return {
            "order_count": int(t.get("order_count") or 0),
            "units_sold": float(t.get("units_sold") or 0.0),
            "revenue": round(revenue, 2),
            "cost": round(cost, 2),
            "gross_profit": round(gross_profit, 2),
            "profit_margin_pct": round(margin_pct, 2),
            "top_medicines": [
                {
                    "medicine_id": str(r["medicine_id"]),
                    "medicine_name": str(r["medicine_name"]),
                    "units_sold": float(r["units_sold"] or 0.0),
                    "revenue": round(float(r["revenue"] or 0.0), 2),
                    "profit": round(float(r["profit"] or 0.0), 2),
                }
                for r in top_rows
            ],
        }

    def get_stock_valuation_metrics(
        self,
        as_of: date,
        branch_id: str | None = None,
    ) -> dict[str, Any]:
        where, params = ["i.quantity > 0"], []
        if branch_id is not None:
            where.append("i.branch_id = %s")
            params.append(self._int_or_none(branch_id))
        try:
            rows = self._query(
                "SELECT i.branch_id, i.batch_id, i.quantity, i.reserved_quantity, b.expiry_date, b.removal_date, "
                "m.removal_days_before_expiry, b.purchase_price, b.selling_price "
                "FROM inventory i "
                "JOIN batches b ON b.batch_id = i.batch_id "
                "JOIN medicines m ON m.medicine_id = b.medicine_id "
                f"WHERE {' AND '.join(where)}",
                params,
            )
        except Exception:
            rows = self._query(
                "SELECT i.branch_id, i.batch_id, i.quantity, i.reserved_quantity, b.expiry_date, "
                "b.purchase_price, b.selling_price "
                "FROM inventory i "
                "JOIN batches b ON b.batch_id = i.batch_id "
                f"WHERE {' AND '.join(where)}",
                params,
            )

        # M8: Include quarantined sub-location units as quarantined/at-risk instead of usable
        m8_quarantine: dict[tuple[str, str], float] = {}
        try:
            q_where = ["ils.quantity > 0", "(bl.location_type = 'quarantine' OR bl.is_sellable = FALSE)"]
            q_params: list[Any] = []
            if branch_id is not None:
                q_where.append("ils.branch_id = %s")
                q_params.append(self._int_or_none(branch_id))
            q_rows = self._query(
                "SELECT ils.branch_id, ils.batch_id, COALESCE(SUM(ils.quantity), 0) AS q_qty "
                "FROM inventory_location_stock ils "
                "JOIN branch_locations bl ON bl.location_id = ils.location_id AND bl.branch_id = ils.branch_id "
                f"WHERE {' AND '.join(q_where)} "
                "GROUP BY ils.branch_id, ils.batch_id",
                q_params,
            )
            m8_quarantine = {
                (str(qr["branch_id"]), str(qr["batch_id"])): float(qr["q_qty"] or 0.0)
                for qr in q_rows
            }
        except Exception:
            m8_quarantine = {}

        total_units = usable_units = expired_units = quarantined_units = 0.0
        total_cost = usable_cost = at_risk_cost = total_retail = 0.0
        for r in rows:
            qty = float(r.get("quantity") or 0.0)
            p_price = float(r.get("purchase_price") or 0.0)
            s_price = float(r.get("selling_price") or 0.0)
            expiry = _as_date(r["expiry_date"])
            rem_raw = r.get("removal_date")
            rem_days = int(r.get("removal_days_before_expiry") or 0)
            eff_rem = _as_date(rem_raw) if rem_raw is not None else (
                expiry - timedelta(days=rem_days) if rem_days > 0 else None
            )
            cost_val = qty * p_price
            retail_val = qty * s_price
            total_units += qty
            total_cost += cost_val
            total_retail += retail_val
            if expiry <= as_of:
                expired_units += qty
                at_risk_cost += cost_val
            elif eff_rem is not None and eff_rem <= as_of:
                quarantined_units += qty
                at_risk_cost += cost_val
            else:
                q_m8 = min(qty, m8_quarantine.get((str(r.get("branch_id")), str(r.get("batch_id"))), 0.0))
                usable_q = max(0.0, qty - q_m8)
                quarantined_units += q_m8
                at_risk_cost += q_m8 * p_price
                usable_units += usable_q
                usable_cost += usable_q * p_price
        return {
            "total_units": round(total_units, 2),
            "usable_units": round(usable_units, 2),
            "expired_units": round(expired_units, 2),
            "quarantined_units": round(quarantined_units, 2),
            "total_cost_value": round(total_cost, 2),
            "usable_cost_value": round(usable_cost, 2),
            "at_risk_cost_value": round(at_risk_cost, 2),
            "total_retail_value": round(total_retail, 2),
        }

    def get_quarantine_locations_stock(self, branch_id: str | None = None) -> list[dict[str, Any]]:
        where = ["ils.quantity > 0", "(bl.location_type = 'quarantine' OR bl.is_sellable = FALSE)"]
        params: list[Any] = []
        if branch_id is not None:
            where.append("ils.branch_id = %s")
            params.append(self._int_or_none(branch_id))
        try:
            rows = self._query(
                "SELECT ils.branch_id, br.branch_name, bl.location_name, bl.location_type, "
                "b.medicine_id, m.medicine_name, b.batch_number, b.expiry_date, ils.quantity "
                "FROM inventory_location_stock ils "
                "JOIN branch_locations bl ON bl.location_id = ils.location_id AND bl.branch_id = ils.branch_id "
                "JOIN branches br ON br.branch_id = ils.branch_id "
                "JOIN batches b ON b.batch_id = ils.batch_id "
                "JOIN medicines m ON m.medicine_id = b.medicine_id "
                f"WHERE {' AND '.join(where)} "
                "ORDER BY ils.branch_id, b.expiry_date",
                params,
            )
            return [
                {
                    "branch_id": str(r["branch_id"]),
                    "branch_name": str(r["branch_name"]),
                    "location_name": str(r["location_name"]),
                    "location_type": str(r["location_type"]),
                    "medicine_id": str(r["medicine_id"]),
                    "medicine_name": str(r["medicine_name"]),
                    "batch_number": str(r["batch_number"]),
                    "expiry_date": _as_date(r["expiry_date"]).isoformat(),
                    "quantity": float(r["quantity"] or 0.0),
                }
                for r in rows
            ]
        except Exception:
            return []

    def get_ai_recommendations(
        self,
        *,
        status: str | None = "pending",
        branch_id: str | None = None,
        limit: int = 20,
    ) -> list[dict[str, Any]]:
        where = ["1=1"]
        params: list[Any] = []
        if status and status.lower() != "all":
            where.append("LOWER(r.status) = %s")
            params.append(status.strip().lower())
        if branch_id is not None:
            bid = self._int_or_none(branch_id)
            where.append("(r.target_branch_id = %s OR r.source_branch_id = %s)")
            params.extend([bid, bid])
        try:
            rows = self._query(
                "SELECT r.recommendation_id, r.recommendation_type, r.status, "
                "r.target_branch_id, tb.branch_name AS target_branch_name, "
                "r.source_branch_id, sb.branch_name AS source_branch_name, "
                "r.medicine_id, m.medicine_name, r.recommended_quantity, "
                "r.estimated_daily_demand, r.current_stock_snapshot, "
                "r.confidence_score, r.reason, r.validation_notes, r.agent_name, r.created_at "
                "FROM ai_recommendations r "
                "JOIN medicines m ON m.medicine_id = r.medicine_id "
                "JOIN branches tb ON tb.branch_id = r.target_branch_id "
                "LEFT JOIN branches sb ON sb.branch_id = r.source_branch_id "
                f"WHERE {' AND '.join(where)} "
                "ORDER BY r.created_at DESC, r.recommendation_id DESC "
                f"LIMIT {int(max(1, min(limit, 50)))}",
                params,
            )
            return [
                {
                    "recommendation_id": int(r["recommendation_id"]),
                    "type": str(r["recommendation_type"]),
                    "status": str(r["status"]),
                    "target_branch_id": str(r["target_branch_id"]),
                    "target_branch_name": str(r["target_branch_name"]),
                    "source_branch_id": _s(r["source_branch_id"]),
                    "source_branch_name": r.get("source_branch_name"),
                    "medicine_id": str(r["medicine_id"]),
                    "medicine_name": str(r["medicine_name"]),
                    "recommended_quantity": int(r["recommended_quantity"] or 0),
                    "estimated_daily_demand": float(r["estimated_daily_demand"] or 0.0),
                    "current_stock_snapshot": int(r["current_stock_snapshot"] or 0),
                    "confidence_score": float(r["confidence_score"]) if r.get("confidence_score") is not None else None,
                    "reason": str(r["reason"] or ""),
                    "validation_notes": r.get("validation_notes"),
                    "agent_name": r.get("agent_name"),
                    "created_at": _as_datetime(r["created_at"]).isoformat() if r.get("created_at") else None,
                }
                for r in rows
            ]
        except Exception:
            return []

    def get_recent_notifications_and_audits(
        self,
        *,
        branch_id: str | None = None,
        limit: int = 15,
    ) -> dict[str, Any]:
        notif_where, notif_params = ["1=1"], []
        if branch_id is not None:
            notif_where.append("(n.branch_id = %s OR n.branch_id IS NULL)")
            notif_params.append(self._int_or_none(branch_id))
        notifications: list[dict[str, Any]] = []
        try:
            nrows = self._query(
                "SELECT n.notification_id, n.branch_id, n.role_name, n.title, n.message, "
                "n.entity_type, n.entity_id, n.is_read, n.created_at "
                "FROM notifications n "
                f"WHERE {' AND '.join(notif_where)} "
                "ORDER BY n.created_at DESC, n.notification_id DESC "
                f"LIMIT {int(max(1, min(limit, 30)))}",
                notif_params,
            )
            notifications = [
                {
                    "notification_id": int(r["notification_id"]),
                    "branch_id": _s(r["branch_id"]),
                    "title": str(r["title"] or ""),
                    "message": str(r["message"] or ""),
                    "entity_type": r.get("entity_type"),
                    "entity_id": r.get("entity_id"),
                    "is_read": bool(r.get("is_read")),
                    "created_at": _as_datetime(r["created_at"]).isoformat() if r.get("created_at") else None,
                }
                for r in nrows
            ]
        except Exception:
            notifications = []

        audits: list[dict[str, Any]] = []
        try:
            arows = self._query(
                "SELECT audit_id, scope, overall_status, findings_count, created_at "
                "FROM ai_inventory_audits "
                "ORDER BY created_at DESC LIMIT 5"
            )
            audits = [
                {
                    "audit_id": str(r["audit_id"]),
                    "scope": str(r.get("scope") or ""),
                    "overall_status": str(r.get("overall_status") or ""),
                    "findings_count": int(r.get("findings_count") or 0),
                    "created_at": _as_datetime(r["created_at"]).isoformat() if r.get("created_at") else None,
                }
                for r in arows
            ]
        except Exception:
            audits = []

        return {"notifications": notifications, "recent_audits": audits}

    def get_suppliers_and_orderpoints_summary(
        self,
        *,
        branch_id: str | None = None,
        limit: int = 25,
    ) -> dict[str, Any]:
        suppliers: list[dict[str, Any]] = []
        try:
            srows = self._query(
                "SELECT supplier_id, supplier_name, contact_person, phone, email, is_active "
                "FROM suppliers WHERE is_active = TRUE ORDER BY supplier_name LIMIT 30"
            )
            suppliers = [
                {
                    "supplier_id": int(r["supplier_id"]),
                    "supplier_name": str(r["supplier_name"]),
                    "contact_person": r.get("contact_person"),
                    "phone": r.get("phone"),
                }
                for r in srows
            ]
        except Exception:
            suppliers = []

        orderpoints: list[dict[str, Any]] = []
        op_where, op_params = ["op.is_active = TRUE"], []
        if branch_id is not None:
            op_where.append("op.branch_id = %s")
            op_params.append(self._int_or_none(branch_id))
        try:
            orows = self._query(
                "SELECT op.branch_id, br.branch_name, op.medicine_id, m.medicine_name, "
                "op.min_quantity, op.max_quantity, op.order_multiple, op.lead_time_days "
                "FROM branch_orderpoints op "
                "JOIN branches br ON br.branch_id = op.branch_id "
                "JOIN medicines m ON m.medicine_id = op.medicine_id "
                f"WHERE {' AND '.join(op_where)} "
                f"ORDER BY op.branch_id, m.medicine_name LIMIT {int(max(1, min(limit, 50)))}",
                op_params,
            )
            orderpoints = [
                {
                    "branch_id": str(r["branch_id"]),
                    "branch_name": str(r["branch_name"]),
                    "medicine_id": str(r["medicine_id"]),
                    "medicine_name": str(r["medicine_name"]),
                    "min_quantity": int(r["min_quantity"] or 0),
                    "max_quantity": int(r["max_quantity"] or 0),
                    "order_multiple": int(r["order_multiple"] or 1),
                    "lead_time_days": int(r["lead_time_days"] or 3),
                }
                for r in orows
            ]
        except Exception:
            orderpoints = []

        return {"suppliers": suppliers, "branch_orderpoints": orderpoints}

    # ---- M6: Lost Sales & Active-Ingredient Alternatives (Contract-First) ------
    def get_lost_sales_map(
        self,
        *,
        days: int = 14,
        branch_id: str | None = None,
    ) -> dict[tuple[str, str], float]:
        """Return {(branch_id, medicine_id): lost_units} from lost_sales_log over the last `days`."""
        today = self._status_date or date.today()
        cutoff = f"{(today - timedelta(days=max(1, days) - 1)).isoformat()} 00:00:00"
        where = ["l.created_at >= %s"]
        params: list[Any] = [cutoff]
        if branch_id is not None:
            where.append("l.branch_id = %s")
            params.append(self._int_or_none(branch_id))
        where_sql = " AND ".join(where)
        for qty_col in ("requested_quantity", "quantity"):
            try:
                rows = self._query(
                    f"SELECT l.branch_id, l.medicine_id, COALESCE(SUM(l.{qty_col}), 0) AS lost_units "
                    f"FROM lost_sales_log l WHERE {where_sql} "
                    "GROUP BY l.branch_id, l.medicine_id",
                    params,
                )
                return {
                    (str(r["branch_id"]), str(r["medicine_id"])): float(r["lost_units"] or 0.0)
                    for r in rows
                    if float(r["lost_units"] or 0.0) > 0.0
                }
            except Exception:
                continue
        return {}

    def get_lost_sales_summary(
        self,
        *,
        branch_id: str | None = None,
        days: int = 7,
        limit: int = 10,
    ) -> list[dict[str, Any]]:
        """Return top medicines by lost sales units and estimated value over the last `days`."""
        today = self._status_date or date.today()
        cutoff = f"{(today - timedelta(days=max(1, days) - 1)).isoformat()} 00:00:00"
        where = ["l.created_at >= %s"]
        params: list[Any] = [cutoff]
        if branch_id is not None:
            where.append("l.branch_id = %s")
            params.append(self._int_or_none(branch_id))
        where_sql = " AND ".join(where)
        lim = int(max(1, min(limit, 50)))

        for name_expr in (
            "COALESCE(m.medicine_name, MAX(l.medicine_name), 'Unknown')",
            "COALESCE(m.medicine_name, 'Unknown')",
        ):
            for qty_col, val_expr in (
                ("requested_quantity", "COALESCE(SUM(l.estimated_value), 0)"),
                ("quantity", "COALESCE(SUM(l.estimated_value), 0)"),
                ("requested_quantity", "COALESCE(SUM(l.requested_quantity * COALESCE(bp.avg_price, 0)), 0)"),
                ("quantity", "COALESCE(SUM(l.quantity * COALESCE(bp.avg_price, 0)), 0)"),
            ):
                try:
                    rows = self._query(
                        f"SELECT l.medicine_id, {name_expr} AS medicine_name, COUNT(*) AS lost_events_count, "
                        f"COALESCE(SUM(l.{qty_col}), 0) AS lost_units, {val_expr} AS estimated_lost_value "
                        "FROM lost_sales_log l "
                        "LEFT JOIN medicines m ON m.medicine_id = l.medicine_id "
                        "LEFT JOIN (SELECT medicine_id, AVG(selling_price) AS avg_price FROM batches WHERE selling_price > 0 GROUP BY medicine_id) bp "
                        "  ON bp.medicine_id = l.medicine_id "
                        f"WHERE {where_sql} "
                        "GROUP BY l.medicine_id, m.medicine_name "
                        f"ORDER BY lost_units DESC, estimated_lost_value DESC LIMIT {lim}",
                        params,
                    )
                    return [
                        {
                            "medicine_id": str(r["medicine_id"]),
                            "medicine_name": str(r["medicine_name"]),
                            "lost_events_count": int(r["lost_events_count"] or 0),
                            "lost_units": round(float(r["lost_units"] or 0.0), 2),
                            "estimated_lost_value": round(float(r["estimated_lost_value"] or 0.0), 2),
                        }
                        for r in rows
                    ]
                except Exception:
                    continue
        return []

    def get_medicine_alternatives(
        self,
        medicine_id: str,
        *,
        branch_id: str | None = None,
        limit: int = 10,
    ) -> dict[str, Any]:
        """Find in-stock alternatives sharing the same active_ingredient (or generic_name fallback)."""
        mid = self._int_or_none(medicine_id)
        if mid is None or mid < 0:
            return {"error": f"Invalid medicine_id: {medicine_id}"}

        target_row: dict[str, Any] | None = None
        match_col = "active_ingredient"
        for col in ("active_ingredient", "generic_name"):
            try:
                rows = self._query(
                    f"SELECT medicine_id, medicine_name, {col} AS ingredient, category_id, unit "
                    "FROM medicines WHERE medicine_id = %s LIMIT 1",
                    [mid],
                )
                if rows:
                    target_row = rows[0]
                    match_col = col
                    if target_row.get("ingredient"):
                        break
            except Exception:
                continue

        if not target_row:
            return {"error": f"Medicine #{medicine_id} not found."}

        ingredient = str(target_row.get("ingredient") or "").strip()
        today = (self._status_date or date.today()).isoformat()
        lim = int(max(1, min(limit, 25)))

        where_stock = [
            "m.is_active = TRUE",
            "m.medicine_id <> %s",
            "i.quantity - i.reserved_quantity > 0",
            "b.expiry_date > %s",
        ]
        params: list[Any] = [mid, today]
        if ingredient:
            where_stock.append(f"LOWER(TRIM(m.{match_col})) = LOWER(TRIM(%s))")
            params.append(ingredient)
            match_basis = match_col
        else:
            return {
                "medicine_id": str(target_row["medicine_id"]),
                "medicine_name": str(target_row["medicine_name"]),
                "active_ingredient": None,
                "match_basis": "none",
                "alternatives": [],
                "note": "No active_ingredient metadata available to match clinically equivalent alternatives.",
            }

        if branch_id is not None:
            where_stock.append("i.branch_id = %s")
            params.append(self._int_or_none(branch_id))

        try:
            alt_rows = self._query(
                "SELECT m.medicine_id, m.medicine_name, m.unit, i.branch_id, br.branch_name, "
                "COALESCE(SUM(i.quantity - i.reserved_quantity), 0) AS available_units, "
                "MAX(b.selling_price) AS selling_price "
                "FROM medicines m "
                "JOIN batches b ON b.medicine_id = m.medicine_id "
                "JOIN inventory i ON i.batch_id = b.batch_id "
                "JOIN branches br ON br.branch_id = i.branch_id "
                f"WHERE {' AND '.join(where_stock)} "
                "GROUP BY m.medicine_id, m.medicine_name, m.unit, i.branch_id, br.branch_name "
                f"ORDER BY available_units DESC, m.medicine_name LIMIT {lim}",
                params,
            )
            alternatives = [
                {
                    "medicine_id": str(r["medicine_id"]),
                    "medicine_name": str(r["medicine_name"]),
                    "unit": str(r.get("unit") or "unit"),
                    "branch_id": str(r["branch_id"]),
                    "branch_name": str(r["branch_name"]),
                    "available_units": round(float(r["available_units"] or 0.0), 2),
                    "selling_price": round(float(r["selling_price"] or 0.0), 2),
                }
                for r in alt_rows
            ]
        except Exception:
            alternatives = []

        return {
            "medicine_id": str(target_row["medicine_id"]),
            "medicine_name": str(target_row["medicine_name"]),
            "active_ingredient": ingredient or None,
            "match_basis": match_basis,
            "alternatives": alternatives,
        }

    # ---- M7: Branch P&L (Admin-only, separates Scrap/Expiry from OPEX) -------
    def get_branch_pnl_report(
        self,
        *,
        start_date: date,
        end_date: date,
    ) -> list[dict[str, Any]]:
        """Compute per-branch P&L: Revenue - COGS - Scrap/Expiry Loss - OPEX."""
        s_dt = f"{start_date.isoformat()} 00:00:00"
        e_dt = f"{(end_date + timedelta(days=1)).isoformat()} 00:00:00"

        branches = [b for b in self.get_branches() if b.is_active]
        rev_by_branch: dict[str, tuple[float, float]] = {}
        try:
            s_rows = self._query(
                "SELECT s.branch_id, COALESCE(SUM(si.line_total), 0) AS revenue, "
                "COALESCE(SUM(si.quantity * b.purchase_price), 0) AS cogs "
                "FROM sales s "
                "JOIN sale_items si ON si.sale_id = s.sale_id "
                "JOIN batches b ON b.batch_id = si.batch_id "
                "WHERE s.created_at >= %s AND s.created_at < %s "
                "GROUP BY s.branch_id",
                [s_dt, e_dt],
            )
            for r in s_rows:
                rev_by_branch[str(r["branch_id"])] = (float(r["revenue"] or 0.0), float(r["cogs"] or 0.0))
        except Exception:
            pass

        scrap_by_branch: dict[str, float] = {}
        try:
            sc_rows = self._query(
                "SELECT sm.branch_id, COALESCE(SUM(sm.quantity * b.purchase_price), 0) AS scrap_loss "
                "FROM stock_movements sm "
                "JOIN batches b ON b.batch_id = sm.batch_id "
                "WHERE sm.movement_type IN ('scrap', 'expired') "
                "AND sm.created_at >= %s AND sm.created_at < %s "
                "GROUP BY sm.branch_id",
                [s_dt, e_dt],
            )
            for r in sc_rows:
                scrap_by_branch[str(r["branch_id"])] = float(r["scrap_loss"] or 0.0)
        except Exception:
            pass

        opex_by_branch: dict[str, float] = {}
        start_ym = start_date.isoformat()[:7]
        end_ym = end_date.isoformat()[:7]
        for col_expr in ("COALESCE(SUM(amount), 0)", "COALESCE(SUM(total_amount), 0)"):
            loaded_opex = False
            for opex_sql, opex_params in (
                (
                    f"SELECT branch_id, {col_expr} AS opex "
                    "FROM branch_opex "
                    "WHERE (period_month IS NOT NULL AND period_month BETWEEN %s AND %s) "
                    "   OR (period_month IS NULL AND created_at >= %s AND created_at < %s) "
                    "GROUP BY branch_id",
                    [start_ym, end_ym, s_dt, e_dt],
                ),
                (
                    f"SELECT branch_id, {col_expr} AS opex "
                    "FROM branch_opex "
                    "WHERE created_at >= %s AND created_at < %s "
                    "GROUP BY branch_id",
                    [s_dt, e_dt],
                ),
            ):
                try:
                    op_rows = self._query(opex_sql, opex_params)
                    for r in op_rows:
                        opex_by_branch[str(r["branch_id"])] = float(r["opex"] or 0.0)
                    loaded_opex = True
                    break
                except Exception:
                    continue
            if loaded_opex:
                break

        report: list[dict[str, Any]] = []
        for br in branches:
            rev, cogs = rev_by_branch.get(br.branch_id, (0.0, 0.0))
            gross = rev - cogs
            scrap = scrap_by_branch.get(br.branch_id, 0.0)
            opex = opex_by_branch.get(br.branch_id, 0.0)
            net_profit = gross - scrap - opex
            report.append(
                {
                    "branch_id": br.branch_id,
                    "branch_name": br.name,
                    "revenue": round(rev, 2),
                    "cogs": round(cogs, 2),
                    "gross_profit": round(gross, 2),
                    "scrap_expiry_loss": round(scrap, 2),
                    "opex": round(opex, 2),
                    "net_profit": round(net_profit, 2),
                    "is_losing": net_profit < 0,
                }
            )
        report.sort(key=lambda x: x["net_profit"])
        return report

    # ---- M8: Liquidity Gap Metrics & Monthly Value Proof ----------------------
    def get_branch_liquidity_metrics(
        self,
        as_of: date,
        *,
        branch_id: str | None = None,
    ) -> dict[str, dict[str, float]]:
        """Compute per-branch avg_daily_cash_egp, overdue_insurance_claims_egp, and dead_stock_value_egp."""
        branches = [b for b in self.get_branches() if b.is_active and (branch_id is None or b.branch_id == branch_id)]
        start_30 = f"{(as_of - timedelta(days=29)).isoformat()} 00:00:00"
        start_90 = f"{(as_of - timedelta(days=89)).isoformat()} 00:00:00"
        end_dt = f"{(as_of + timedelta(days=1)).isoformat()} 00:00:00"
        claim_cutoff = f"{(as_of - timedelta(days=30)).isoformat()} 00:00:00"

        cash_by_branch: dict[str, float] = {}
        try:
            c_rows = self._query(
                "SELECT branch_id, COALESCE(SUM(total_amount), 0) AS total_sales "
                "FROM sales WHERE created_at >= %s AND created_at < %s GROUP BY branch_id",
                [start_30, end_dt],
            )
            for r in c_rows:
                cash_by_branch[str(r["branch_id"])] = float(r["total_sales"] or 0.0) / 30.0
        except Exception:
            pass

        claims_by_branch: dict[str, float] = {}
        for sql_try in (
            "SELECT branch_id, COALESCE(SUM(claim_amount - COALESCE(collected_amount, 0)), 0) AS overdue "
            "FROM insurance_claims WHERE status IN ('pending', 'overdue', 'submitted') AND created_at <= %s GROUP BY branch_id",
            "SELECT branch_id, COALESCE(SUM(insurance_claim), 0) AS overdue "
            "FROM sales WHERE insurance_claim > 0 AND created_at <= %s GROUP BY branch_id",
        ):
            try:
                cl_rows = self._query(sql_try, [claim_cutoff])
                for r in cl_rows:
                    claims_by_branch[str(r["branch_id"])] = float(r["overdue"] or 0.0)
                break
            except Exception:
                continue

        dead_by_branch: dict[str, float] = {}
        try:
            d_rows = self._query(
                "SELECT i.branch_id, COALESCE(SUM(i.quantity * b.purchase_price), 0) AS dead_val "
                "FROM inventory i "
                "JOIN batches b ON b.batch_id = i.batch_id "
                "WHERE i.quantity > 0 AND b.expiry_date > %s "
                "AND NOT EXISTS ("
                "  SELECT 1 FROM sale_items si JOIN sales s ON s.sale_id = si.sale_id "
                "  JOIN batches sb ON sb.batch_id = si.batch_id "
                "  WHERE s.branch_id = i.branch_id AND sb.medicine_id = b.medicine_id "
                "  AND s.created_at >= %s AND s.created_at < %s"
                ") GROUP BY i.branch_id",
                [as_of.isoformat(), start_90, end_dt],
            )
            for r in d_rows:
                dead_by_branch[str(r["branch_id"])] = float(r["dead_val"] or 0.0)
        except Exception:
            pass

        return {
            br.branch_id: {
                "avg_daily_cash_egp": round(cash_by_branch.get(br.branch_id, 0.0), 2),
                "overdue_insurance_claims_egp": round(claims_by_branch.get(br.branch_id, 0.0), 2),
                "dead_stock_value_egp": round(dead_by_branch.get(br.branch_id, 0.0), 2),
            }
            for br in branches
        }

    def get_monthly_value_proof(
        self,
        as_of: date,
        *,
        days: int = 30,
    ) -> dict[str, Any]:
        """Compile per-branch and chain-wide Monthly Value Proof summary for the Pilot owner."""
        start_dt = f"{(as_of - timedelta(days=max(1, days) - 1)).isoformat()} 00:00:00"
        end_dt = f"{(as_of + timedelta(days=1)).isoformat()} 00:00:00"
        branches = [b for b in self.get_branches() if b.is_active]

        transfer_saved: dict[str, tuple[int, float]] = {}
        try:
            t_rows = self._query(
                "SELECT r.target_branch_id AS branch_id, COUNT(*) AS cnt, "
                "COALESCE(SUM(r.recommended_quantity * COALESCE(bp.avg_sell, 0)), 0) AS saved_egp "
                "FROM ai_recommendations r "
                "LEFT JOIN (SELECT medicine_id, AVG(selling_price) AS avg_sell FROM batches WHERE selling_price > 0 GROUP BY medicine_id) bp "
                "  ON bp.medicine_id = r.medicine_id "
                "WHERE r.recommendation_type = 'transfer' AND r.status IN ('approved', 'executed') "
                "AND r.created_at >= %s AND r.created_at < %s "
                "GROUP BY r.target_branch_id",
                [start_dt, end_dt],
            )
            for r in t_rows:
                transfer_saved[str(r["branch_id"])] = (int(r["cnt"] or 0), float(r["saved_egp"] or 0.0))
        except Exception:
            pass

        expiry_saved: dict[str, float] = {}
        try:
            e_rows = self._query(
                "SELECT i.branch_id, COALESCE(SUM(i.quantity * b.purchase_price), 0) AS at_risk_flagged "
                "FROM inventory i JOIN batches b ON b.batch_id = i.batch_id "
                "WHERE i.quantity > 0 AND b.expiry_date > %s AND b.expiry_date <= %s "
                "GROUP BY i.branch_id",
                [as_of.isoformat(), (as_of + timedelta(days=180)).isoformat()],
            )
            for r in e_rows:
                expiry_saved[str(r["branch_id"])] = float(r["at_risk_flagged"] or 0.0)
        except Exception:
            pass

        liq_map = self.get_branch_liquidity_metrics(as_of)
        per_branch: list[dict[str, Any]] = []
        for br in branches:
            cnt, t_egp = transfer_saved.get(br.branch_id, (0, 0.0))
            exp_egp = expiry_saved.get(br.branch_id, 0.0)
            liq = liq_map.get(br.branch_id, {})
            total_val = round(t_egp + (exp_egp * 0.25), 2)
            per_branch.append(
                {
                    "branch_id": br.branch_id,
                    "branch_name": br.name,
                    "approved_ai_transfers_count": cnt,
                    "transfers_value_saved_egp": round(t_egp, 2),
                    "expiry_window_protected_egp": round(exp_egp, 2),
                    "dead_stock_value_egp": round(float(liq.get("dead_stock_value_egp") or 0.0), 2),
                    "overdue_insurance_claims_egp": round(float(liq.get("overdue_insurance_claims_egp") or 0.0), 2),
                    "estimated_monthly_value_proof_egp": total_val,
                }
            )

        return {
            "period_days": days,
            "as_of": as_of.isoformat(),
            "chain_total_value_proof_egp": round(sum(b["estimated_monthly_value_proof_egp"] for b in per_branch), 2),
            "chain_transfers_saved_egp": round(sum(b["transfers_value_saved_egp"] for b in per_branch), 2),
            "chain_expiry_protected_egp": round(sum(b["expiry_window_protected_egp"] for b in per_branch), 2),
            "branches": per_branch,
        }

    def get_tracked_medicine_ids(self, branch_id: str | None = None) -> set[str]:
        """Return only active medicine IDs stocked in inventory or configured in branch_orderpoints,
        avoiding 27.6k-catalog N+1 explosions in chatbot & monitoring loops."""
        ids: set[str] = set()
        b_int = self._int_or_none(branch_id) if branch_id is not None else None
        inv_sql = (
            "SELECT DISTINCT b.medicine_id FROM inventory i "
            "JOIN batches b ON b.batch_id = i.batch_id "
            "JOIN medicines m ON m.medicine_id = b.medicine_id "
            "WHERE m.is_active = TRUE"
        )
        inv_params: list[Any] = []
        if b_int is not None:
            inv_sql += " AND i.branch_id = %s"
            inv_params.append(b_int)
        for r in self._query(inv_sql, inv_params):
            ids.add(str(r["medicine_id"]))

        try:
            op_sql = (
                "SELECT DISTINCT op.medicine_id FROM branch_orderpoints op "
                "JOIN medicines m ON m.medicine_id = op.medicine_id "
                "WHERE op.is_active = 1 AND m.is_active = TRUE"
            )
            op_params: list[Any] = []
            if b_int is not None:
                op_sql += " AND op.branch_id = %s"
                op_params.append(b_int)
            for r in self._query(op_sql, op_params):
                ids.add(str(r["medicine_id"]))
        except Exception:
            pass
        return ids
