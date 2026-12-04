"""Minimal zero-dependency .env loader for local CLI & service entrypoints."""
from __future__ import annotations

import os
from pathlib import Path


def load_env_file(env_path: str | Path | None = None) -> Path | None:
    """Load key=value pairs from .env without overriding existing environment variables."""
    target = Path(env_path) if env_path else Path(__file__).resolve().parents[3] / ".env"
    if not target.is_file():
        return None
    for raw_line in target.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip('"').strip("'")
        if key:
            os.environ.setdefault(key, value)
    return target
