"""Start the read-only chatbot HTTP service. Put its URL in backend/.env as AI_CHATBOT_URL (e.g. http://localhost:8001/).

Environment: DB_* (SELECT-only account), AI_AGENT_API_KEY (same value as the backend), CHATBOT_PORT (default 8001).
"""
from __future__ import annotations

import os

from pharmacy_ai.data_access import SqlInventoryRepository, connect_from_env
from pharmacy_ai.integration.chatbot_service import make_server

from pharmacy_ai.integration.env_loader import load_env_file




def repo_factory():
    connection = connect_from_env()
    return SqlInventoryRepository(connection), connection.close


if __name__ == "__main__":

    load_env_file()


    port = int(os.environ.get("CHATBOT_PORT", "8001"))
    server = make_server(repo_factory, port=port, api_key=os.environ.get("AI_AGENT_API_KEY"))
    print(f"Chatbot service listening on :{port}")
    server.serve_forever()
