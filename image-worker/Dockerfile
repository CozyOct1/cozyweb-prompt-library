FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt && \
    addgroup --system --gid 10001 image-worker && \
    adduser --system --uid 10001 --ingroup image-worker --no-create-home image-worker

COPY worker.py .
USER 10001:10001
EXPOSE 8000
CMD ["python", "-m", "uvicorn", "worker:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1", "--no-server-header"]
