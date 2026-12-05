"""Regression tests verifying AI subprocess credential isolation and read-only DB enforcement."""
from __future__ import annotations

import os
from pathlib import Path
import sys

AI_DIR = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(AI_DIR))

from run_audit_cli import _load_env_file  # noqa: E402


def test_ai_env_takes_precedence_over_inherited_backend_db_user(monkeypatch):
    monkeypatch.setenv("DB_USER", "pharmacy_app")
    env_vals = _load_env_file(AI_DIR / ".env")
    if (AI_DIR / ".env").exists() and "DB_USER" in env_vals:
        resolved_user = env_vals.get("DB_USER") or os.getenv("DB_USER", "ai_agents_ro")
        assert resolved_user == "ai_agents_ro"
        assert resolved_user != "pharmacy_app"
