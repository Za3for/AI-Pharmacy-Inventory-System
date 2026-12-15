"""Start the read-only chatbot HTTP service. Put its URL in backend/.env as AI_CHATBOT_URL (e.g. http://localhost:8001/).

Environment: DB_* (SELECT-only account), AI_AGENT_API_KEY (same value as the backend), CHATBOT_PORT (default 8001).
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

# Ensure `AI/src` is importable even when invoked directly without editable install
sys.path.insert(0, str(Path(__file__).resolve().parent / "src"))

from pharmacy_ai.data_access import SqlInventoryRepository, connect_from_env  # noqa: E402
from pharmacy_ai.integration.chatbot_service import make_server  # noqa: E402
from pharmacy_ai.integration.env_loader import load_env_file  # noqa: E402


def repo_factory():
    connection = connect_from_env()
    return SqlInventoryRepository(connection), connection.close


if __name__ == "__main__":
    load_env_file()
    port = int(os.environ.get("CHATBOT_PORT") or os.environ.get("PORT") or "8001")
    server = make_server(repo_factory, port=port, api_key=os.environ.get("AI_AGENT_API_KEY"))
    print(
        f"Chatbot service listening on :{port} "
        f"(PORT={os.environ.get('PORT')}, CHATBOT_PORT={os.environ.get('CHATBOT_PORT')}, "
        f"AI_MAX_CONCURRENCY={os.environ.get('AI_MAX_CONCURRENCY', '4')})",
        flush=True,
    )
    server.serve_forever()
