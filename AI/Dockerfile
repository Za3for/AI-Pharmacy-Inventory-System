FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt pyproject.toml ./
RUN pip install --no-cache-dir --upgrade pip \
    && pip install --no-cache-dir -r requirements.txt

COPY config ./config
COPY src ./src
COPY run_chatbot_service.py run_agents_job.py run_audit_cli.py run_simulation_cli.py ./

ENV PYTHONUNBUFFERED=1
ENV CHATBOT_PORT=8001
EXPOSE 8001

CMD ["python", "run_chatbot_service.py"]
