# The host agent itself, packaged as a container (used by docker compose in dev).
# It controls Docker on the host through the mounted /var/run/docker.sock.
FROM python:3.12-slim

ENV PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1
WORKDIR /app
COPY requirements.txt .
RUN pip install -r requirements.txt
COPY agent ./agent

CMD ["python", "-m", "agent"]
