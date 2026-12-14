"""Regression tests for R1.2 AI stability, headers, Arabic keywords, and N+1 tracked-medicine scoping."""
from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from datetime import date

from pharmacy_ai.chatbot.tools import get_branch_alerts, get_critical_shortages_and_expiry
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access.models import Branch, InventoryBatch, Medicine
from pharmacy_ai.integration.chatbot_service import _ALERT_WORDS, _STATUS_WORDS, make_server


class _StubRepo:
    def __init__(self, branches, medicines, batches, tracked_ids=None):
        self._branches = branches
        self._medicines = medicines
        self._batches = batches
        self._tracked_ids = tracked_ids

    def get_branches(self):
        return list(self._branches)

    def get_medicines(self):
        return list(self._medicines)

    def get_batches(self, branch_id=None, medicine_id=None):
        return [
            b for b in self._batches
            if (branch_id is None or b.branch_id == branch_id)
            and (medicine_id is None or b.medicine_id == medicine_id)
        ]

    def get_sales_history(self, start_date=None, end_date=None, branch_id=None, medicine_id=None):
        return []

    def get_inventory_transactions(self, start_at=None, end_at=None, branch_id=None, medicine_id=None):
        return []

    def get_confirmed_transfers(self, branch_id=None, medicine_id=None):
        return []

    def get_open_purchase_orders(self, branch_id=None, medicine_id=None):
        return []

    def get_tracked_medicine_ids(self, branch_id=None):
        return set(self._tracked_ids or set())


def test_r1_2_arabic_keywords_not_overwritten():
    assert "نواقص" in _ALERT_WORDS
    assert "صلاحية" in _ALERT_WORDS
    assert "كام" in _STATUS_WORDS
    assert "متوفر" in _STATUS_WORDS


def test_r1_2_tracked_medicine_ids_avoids_scanning_untracked_catalog():
    meds = [
        Medicine(medicine_id="M1", name="Panadol", unit_cost=10.0, is_active=True),
        Medicine(medicine_id="M2", name="UnstockedCatalogDrug", unit_cost=5.0, is_active=True),
    ]
    branches = [Branch(branch_id="1", name="Main", is_active=True)]
    batches = [
        InventoryBatch(
            batch_id="B1",
            branch_id="1",
            medicine_id="M1",
            batch_number="BN-1",
            quantity=5.0,
            reserved_quantity=0.0,
            expiry_date=date(2027, 6, 1),
            status="AVAILABLE",
        )
    ]

    repo = _StubRepo(branches=branches, medicines=meds, batches=batches, tracked_ids={"M1"})
    config = load_policy_config()

    alerts_res = get_branch_alerts(repo, config, "1", date(2026, 12, 14))
    assert all(a.medicine_id == "M1" for a in alerts_res.alerts)

    short_res = get_critical_shortages_and_expiry(repo, config, date(2026, 12, 14), branch_id="1")
    assert all(s.medicine_id == "M1" for s in short_res.shortages)


def test_r1_2_http_security_headers_and_non_dict_json_rejected():
    repo = _StubRepo(
        branches=[Branch(branch_id="1", name="Main", is_active=True)],
        medicines=[],
        batches=[],
    )
    server = make_server(lambda: (repo, lambda: None), host="127.0.0.1", port=0, api_key="test-key-123")
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/health", timeout=5) as resp:
            assert resp.status == 200
            assert resp.headers.get("X-Content-Type-Options") == "nosniff"
            assert resp.headers.get("X-Frame-Options") == "DENY"
            assert resp.headers.get("Cache-Control") == "no-store"

        req = urllib.request.Request(
            f"http://127.0.0.1:{port}/",
            data=json.dumps(["not", "a", "dict"]).encode("utf-8"),
            headers={"Content-Type": "application/json", "X-Agent-Api-Key": "test-key-123"},
            method="POST",
        )
        try:
            urllib.request.urlopen(req, timeout=5)
            assert False, "Expected HTTP 400"
        except urllib.error.HTTPError as err:
            assert err.code == 400
    finally:
        server.shutdown()
        server.server_close()
