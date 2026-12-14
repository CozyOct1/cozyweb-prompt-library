FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
ARG PIP_INDEX_URL=
RUN pip install --no-cache-dir ${PIP_INDEX_URL:+--index-url "$PIP_INDEX_URL"} -r requirements.txt \
    && groupadd --gid 10001 prompt-library \
    && useradd --uid 10001 --gid 10001 --no-create-home --shell /usr/sbin/nologin prompt-library \
    && install -d -o 10001 -g 10001 -m 0750 /data

COPY app.py auth.py media.py ./
COPY web/ ./web/

USER 10001:10001
EXPOSE 8080
CMD ["python", "-m", "uvicorn", "app:app", "--host", "0.0.0.0", "--port", "8080"]
