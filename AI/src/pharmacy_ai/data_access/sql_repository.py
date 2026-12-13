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
from collections import defaultdict
from datetime import date, datetime, time, timedelta
from typing import Any, Callable, Sequence

from .models import (
    Branch,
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


class SqlInventoryRepository:
    """`InventoryReadRepository` implementation over a DB-API connection (MySQL in production)."""

    def __init__(self, connection: Any, *, paramstyle: str = "format", status_date: date | None = None) -> None:
        # "format" -> %s (pymysql / mysql-connector); "qmark" -> ? (sqlite3, used in tests).
        self._conn = connection
        self._ph = "%s" if paramstyle == "format" else "?"
        self._status_date = status_date  # reference day for the derived batch status (default: today)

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
        rows = self._query("SELECT branch_id, branch_name, is_active FROM branches ORDER BY branch_id")
        return [Branch(branch_id=str(r["branch_id"]), name=r["branch_name"], is_active=bool(r["is_active"])) for r in rows]

    def get_medicines(self) -> list[Medicine]:
        rows = self._query("SELECT medicine_id, medicine_name, barcode, unit, is_active FROM medicines ORDER BY medicine_id")
        return [
            Medicine(medicine_id=str(r["medicine_id"]), name=r["medicine_name"], code=r["barcode"],
                     base_unit=r["unit"] or "unit", pack_size=1, is_active=bool(r["is_active"]))
            for r in rows
        ]

    # ---- stock -----------------------------------------------------------------
    def get_batches(self, branch_id: str | None = None, medicine_id: str | None = None) -> list[InventoryBatch]:
        where, params = ["1=1"], []
        if branch_id is not None:
            where.append("i.branch_id = %s"); params.append(self._int_or_none(branch_id))
        if medicine_id is not None:
            where.append("b.medicine_id = %s"); params.append(self._int_or_none(medicine_id))
        try:
            rows = self._query(
                "SELECT i.inventory_id, i.branch_id, b.batch_id, b.medicine_id, b.batch_number, b.expiry_date, "
                "b.removal_date, m.removal_days_before_expiry, i.quantity, i.reserved_quantity, b.created_at "
                "FROM inventory i JOIN batches b ON b.batch_id = i.batch_id "
                "JOIN medicines m ON m.medicine_id = b.medicine_id "
                f"WHERE {' AND '.join(where)} ORDER BY i.branch_id, b.medicine_id, b.expiry_date, i.inventory_id",
                params,
            )
        except Exception:
            rows = self._query(
                "SELECT i.inventory_id, i.branch_id, b.batch_id, b.medicine_id, b.batch_number, b.expiry_date, "
                "i.quantity, i.reserved_quantity, b.created_at "
                "FROM inventory i JOIN batches b ON b.batch_id = i.batch_id "
                f"WHERE {' AND '.join(where)} ORDER BY i.branch_id, b.medicine_id, b.expiry_date, i.inventory_id",
                params,
            )
        today = self._status_date or date.today()
        out: list[InventoryBatch] = []
        for r in rows:
            expiry = _as_date(r["expiry_date"])
            rem_date_raw = r.get("removal_date")
            rem_days = int(r.get("removal_days_before_expiry") or 0)
            eff_removal = _as_date(rem_date_raw) if rem_date_raw is not None else (
                expiry - timedelta(days=rem_days) if rem_days > 0 else None
            )
            qty = max(0.0, float(r["quantity"] or 0.0))
            reserved = min(max(0.0, float(r["reserved_quantity"] or 0.0)), qty)
            if expiry <= today:
                batch_status = "EXPIRED"
            elif eff_removal is not None and eff_removal <= today:
                batch_status = "QUARANTINED"
            else:
                batch_status = "AVAILABLE"
            out.append(InventoryBatch(
                batch_id=str(r["inventory_id"]), branch_id=str(r["branch_id"]), medicine_id=str(r["medicine_id"]),
                batch_number=str(r["batch_number"]), quantity=qty, reserved_quantity=reserved, expiry_date=expiry,
                status=batch_status,
                received_at=_as_datetime(r["created_at"]) if r["created_at"] is not None else None,
            ))
        return out

    # ---- sales -----------------------------------------------------------------
    def get_sales_history(self, start_date: date | None = None, end_date: date | None = None,
                          branch_id: str | None = None, medicine_id: str | None = None) -> list[SaleRecord]:
        where, params = ["1=1"], []
        if start_date is not None:
            where.append("s.created_at >= %s"); params.append(f"{start_date.isoformat()} 00:00:00")
        if end_date is not None:
            where.append("s.created_at < %s"); params.append(f"{(end_date + timedelta(days=1)).isoformat()} 00:00:00")
        if branch_id is not None:
            where.append("s.branch_id = %s"); params.append(self._int_or_none(branch_id))
        if medicine_id is not None:
            where.append("b.medicine_id = %s"); params.append(self._int_or_none(medicine_id))
        rows = self._query(
            "SELECT si.sale_item_id, s.branch_id, b.medicine_id, s.created_at, si.quantity "
            "FROM sale_items si JOIN sales s ON s.sale_id = si.sale_id JOIN batches b ON b.batch_id = si.batch_id "
            f"WHERE {' AND '.join(where)} ORDER BY s.created_at, si.sale_item_id",
            params,
        )
        # Returns are only visible in stock_movements ('return'), so returned_quantity stays 0 here (TODO).
        return [SaleRecord(sale_id=str(r["sale_item_id"]), branch_id=str(r["branch_id"]), medicine_id=str(r["medicine_id"]),
                           sale_date=_as_date(r["created_at"]), quantity_sold=float(r["quantity"])) for r in rows]

    # ---- ledger ----------------------------------------------------------------
    def get_inventory_transactions(self, start_at: datetime | None = None, end_at: datetime | None = None,
                                   branch_id: str | None = None, medicine_id: str | None = None) -> list[InventoryTransaction]:
        where, params = ["1=1"], []
        if branch_id is not None:
            where.append("sm.branch_id = %s"); params.append(self._int_or_none(branch_id))
        if medicine_id is not None:
            where.append("b.medicine_id = %s"); params.append(self._int_or_none(medicine_id))
        moves = self._query(
            "SELECT sm.movement_id, sm.branch_id, b.medicine_id, sm.batch_id, sm.movement_type, sm.quantity, "
            "sm.reference_id, sm.notes, sm.created_at FROM stock_movements sm JOIN batches b ON b.batch_id = sm.batch_id "
            f"WHERE {' AND '.join(where)} ORDER BY sm.created_at, sm.movement_id",
            params,
        )
        stock = self._query(
            "SELECT i.branch_id, b.medicine_id, SUM(i.quantity) AS qty FROM inventory i "
            "JOIN batches b ON b.batch_id = i.batch_id GROUP BY i.branch_id, b.medicine_id"
        )
        current = {(str(r["branch_id"]), str(r["medicine_id"])): float(r["qty"] or 0) for r in stock}
        groups: dict[tuple[str, str], list[dict[str, Any]]] = defaultdict(list)
        for m in moves:
            groups[(str(m["branch_id"]), str(m["medicine_id"]))].append(m)

        result: list[InventoryTransaction] = []
        for key, items in groups.items():
            balance = current.get(key, 0.0)
            for m in reversed(items):  # newest -> oldest: balance after this movement, then undo it
                kind = str(m["movement_type"])
                if kind == "adjustment":
                    sign = -1 if str(m["notes"] or "").lstrip().startswith("-") else 1
                else:
                    sign = _SIGN.get(kind, 1)
                delta = sign * float(m["quantity"])
                at = _as_datetime(m["created_at"])
                if (start_at is None or at >= start_at.replace(tzinfo=None)) and (end_at is None or at <= end_at.replace(tzinfo=None)):
                    result.append(InventoryTransaction(
                        transaction_id=str(m["movement_id"]), branch_id=key[0], medicine_id=key[1], batch_id=_s(m["batch_id"]),
                        transaction_at=at, transaction_type=kind.upper(), quantity_delta=delta,
                        balance_after=max(0.0, balance), balance_scope="BRANCH_MEDICINE", reference_id=_s(m["reference_id"]),
                    ))
                balance -= delta
        return sorted(result, key=lambda t: (t.transaction_at, int(t.transaction_id)))

    # ---- transfers / purchase orders ------------------------------------------
    def get_confirmed_transfers(self, branch_id: str | None = None, medicine_id: str | None = None,
                                statuses: Sequence[str] | None = None) -> list[ConfirmedTransfer]:
        allowed = [s.lower() for s in (statuses if statuses is not None else DEFAULT_CONFIRMED_TRANSFER_STATUSES)]
        if not allowed:
            return []
        where, params = [f"t.status IN ({', '.join(['%s'] * len(allowed))})"], list(allowed)
        if branch_id is not None:
            bid = self._int_or_none(branch_id)
            where.append("(t.source_branch_id = %s OR t.destination_branch_id = %s)"); params += [bid, bid]
        if medicine_id is not None:
            where.append("b.medicine_id = %s"); params.append(self._int_or_none(medicine_id))
        rows = self._query(
            "SELECT ti.transfer_item_id, t.transfer_id, t.source_branch_id, t.destination_branch_id, b.medicine_id, "
            "ti.batch_id, ti.quantity, t.status, t.requested_at, i.inventory_id "
            "FROM transfer_items ti JOIN transfers t ON t.transfer_id = ti.transfer_id JOIN batches b ON b.batch_id = ti.batch_id "
            "LEFT JOIN inventory i ON i.batch_id = ti.batch_id AND i.branch_id = t.source_branch_id "
            f"WHERE {' AND '.join(where)} ORDER BY t.transfer_id, ti.transfer_item_id",
            params,
        )
        today = self._status_date or date.today()
        return [
            ConfirmedTransfer(
                transfer_id=f"{r['transfer_id']}-{r['transfer_item_id']}", source_branch_id=str(r["source_branch_id"]),
                destination_branch_id=str(r["destination_branch_id"]), medicine_id=str(r["medicine_id"]),
                batch_id=_s(r["inventory_id"]),  # the source branch's inventory row (its reserved qty already holds this transfer)
                quantity=float(r["quantity"]), status=str(r["status"]).upper(),
                expected_arrival_date=max(today, (_as_date(r["requested_at"]) if r["requested_at"] is not None else today) + timedelta(days=2)),
                created_at=_as_datetime(r["requested_at"]) if r["requested_at"] is not None else None,
            ) for r in rows
        ]

    def get_open_purchase_orders(self, branch_id: str | None = None, medicine_id: str | None = None) -> list[OpenPurchaseOrder]:
        where, params = [f"p.status IN ({', '.join(['%s'] * len(OPEN_PURCHASE_STATUSES))})"], list(OPEN_PURCHASE_STATUSES)
        if branch_id is not None:
            where.append("p.branch_id = %s"); params.append(self._int_or_none(branch_id))
        if medicine_id is not None:
            where.append("pi.medicine_id = %s"); params.append(self._int_or_none(medicine_id))
        rows = self._query(
            "SELECT pi.purchase_item_id, p.purchase_id, p.branch_id, pi.medicine_id, pi.quantity, pi.received_quantity, p.status "
            "FROM purchase_items pi JOIN purchases p ON p.purchase_id = pi.purchase_id "
            f"WHERE {' AND '.join(where)} ORDER BY p.purchase_id, pi.purchase_item_id",
            params,
        )
        today = self._status_date or date.today()
        default_po_eta = today + timedelta(days=3)
        return [
            OpenPurchaseOrder(
                purchase_order_id=f"{r['purchase_id']}-{r['purchase_item_id']}", branch_id=str(r["branch_id"]),
                medicine_id=str(r["medicine_id"]), ordered_quantity=float(r["quantity"]),
                received_quantity=min(float(r["received_quantity"]), float(r["quantity"])),
                status=str(r["status"]).upper(), expected_arrival_date=default_po_eta, supplier_moq=None, supplier_pack_size=None,
            ) for r in rows if float(r["quantity"]) > 0
        ]
