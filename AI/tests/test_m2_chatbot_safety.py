"""Milestone 2 (P0) tests: clinical refusal guardrail, fallback usable stock, and transfer approval scope."""
from __future__ import annotations

import sqlite3
from datetime import date

from pharmacy_ai.chatbot.llm_copilot import _build_system_instruction
from pharmacy_ai.config import load_policy_config
from pharmacy_ai.data_access.sql_repository import SqlInventoryRepository
from pharmacy_ai.integration.chatbot_service import answer_question


def _make_sqlite_repo() -> SqlInventoryRepository:
    conn = sqlite3.connect(":memory:")
    conn.executescript(
        """
        CREATE TABLE branches (branch_id INT PRIMARY KEY, branch_name TEXT, is_active INT);
        CREATE TABLE medicines (
            medicine_id INT PRIMARY KEY, medicine_name TEXT, barcode TEXT, unit TEXT,
            minimum_stock INT, removal_days_before_expiry INT DEFAULT 0, criticality INT DEFAULT 1, is_active INT
        );
        CREATE TABLE batches (
            batch_id INT PRIMARY KEY, medicine_id INT, batch_number TEXT, expiry_date TEXT,
            removal_date TEXT, purchase_price REAL, selling_price REAL, created_at TEXT
        );
        CREATE TABLE inventory (
            inventory_id INT PRIMARY KEY, branch_id INT, batch_id INT, quantity INT, reserved_quantity INT DEFAULT 0
        );
        CREATE TABLE branch_locations (
            location_id INT PRIMARY KEY, branch_id INT, location_code TEXT, location_name TEXT,
            location_type TEXT, is_sellable INT, is_active INT
        );
        CREATE TABLE inventory_location_stock (
            loc_stock_id INT PRIMARY KEY, branch_id INT, location_id INT, batch_id INT, quantity INT
        );
        CREATE TABLE ai_recommendations (
            recommendation_id INT PRIMARY KEY, recommendation_type TEXT, target_branch_id INT,
            source_branch_id INT, medicine_id INT, recommended_quantity INT, status TEXT
        );

        INSERT INTO branches VALUES (1, 'Maadi', 1), (2, 'Nasr City', 1), (3, 'Dokki', 1);
        INSERT INTO medicines VALUES (10, 'Panadol Extra', '111', 'box', 20, 0, 1, 1);
        -- Expired batch with 50 units + Valid-date batch with 30 units ALL inside Quarantine
        INSERT INTO batches VALUES (100, 10, 'EXP-50', '2025-01-01', NULL, 20, 30, '2024-01-01 00:00:00');
        INSERT INTO batches VALUES (101, 10, 'QUAR-30', '2028-01-01', NULL, 20, 30, '2026-01-01 00:00:00');
        INSERT INTO inventory VALUES (1, 1, 100, 50, 0), (2, 1, 101, 30, 0);
        INSERT INTO branch_locations VALUES (10, 1, 'Q1', 'Quarantine', 'quarantine', 0, 1);
        INSERT INTO inventory_location_stock VALUES (1, 1, 10, 101, 30);
        INSERT INTO ai_recommendations VALUES (7, 'transfer', 1, 2, 10, 15, 'pending');
        INSERT INTO ai_recommendations VALUES (8, 'purchase', 1, NULL, 10, 25, 'pending');
        """
    )
    return SqlInventoryRepository(conn, paramstyle="qmark", status_date=date(2026, 12, 15))


def test_m2_system_instruction_contains_clinical_refusal_guardrail():
    prompt = _build_system_instruction(None, date(2026, 12, 15)).lower()
    assert "dosage" in prompt or "medical advice" in prompt
    assert "never" in prompt and "clinical" in prompt


def test_m2_clinical_questions_refused_deterministically_ar_and_en(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    repo = _make_sqlite_repo()
    cfg = load_policy_config()

    res_ar = answer_question("ما هي جرعة بنادول لطفل عمره 3 سنوات؟", {"branchId": 1}, repo, cfg, date(2026, 12, 15))
    assert res_ar.get("source") == "clinical_safety_guard"
    assert "المخزون" in res_ar["answer"] or "طبي" in res_ar["answer"]

    res_en = answer_question("Is Panadol safe during pregnancy and what dosage?", {"branchId": 1}, repo, cfg, date(2026, 12, 15))
    assert res_en.get("source") == "clinical_safety_guard"
    assert "medical" in res_en["answer"].lower() or "dosage" in res_en["answer"].lower()


def test_m2_fallback_excludes_expired_and_quarantined_stock(monkeypatch):
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    repo = _make_sqlite_repo()
    cfg = load_policy_config()

    med_res = answer_question("كمية بنادول كام؟", {"branchId": 1}, repo, cfg, date(2026, 12, 15))
    assert med_res["data"].get("total_qty", 0) == 0
    assert "متوفر بمخزون آمن" not in med_res["answer"]

    low_res = answer_question("إيه النواقص؟", {"branchId": 1}, repo, cfg, date(2026, 12, 15))
    low_rows = low_res["data"].get("low_stock", [])
    assert any(r["medicine_name"] == "Panadol Extra" and float(r["total_qty"]) == 0 for r in low_rows)


def test_m2_transfer_approval_scope_requires_source_branch():
    from pharmacy_ai.chatbot.llm_copilot import _check_recommendation_scope

    transfer_row = {"recommendation_type": "transfer", "source_branch_id": 2, "target_branch_id": 1}
    assert _check_recommendation_scope(transfer_row, "2", "approve") is None
    assert _check_recommendation_scope(transfer_row, "1", "approve") is not None
    assert _check_recommendation_scope(transfer_row, "3", "approve") is not None
    assert _check_recommendation_scope(transfer_row, "1", "reject") is None
    assert _check_recommendation_scope(transfer_row, "2", "reject") is None
    assert _check_recommendation_scope(transfer_row, "3", "reject") is not None
    assert _check_recommendation_scope(transfer_row, None, "approve") is None

    purchase_row = {"recommendation_type": "purchase", "source_branch_id": None, "target_branch_id": 1}
    assert _check_recommendation_scope(purchase_row, "1", "approve") is None
    assert _check_recommendation_scope(purchase_row, "2", "approve") is not None
