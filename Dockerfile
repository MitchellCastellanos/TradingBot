# Demo pública (datos ficticios, con clave). NO usar con datos reales.
FROM node:22-slim AS web
WORKDIR /w/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.13-slim
WORKDIR /app
COPY backend/requirements.txt backend/
RUN pip install --no-cache-dir -r backend/requirements.txt
COPY backend/app backend/app
COPY --from=web /w/frontend/dist frontend/dist
RUN useradd -m app && mkdir -p /data && chown app /data
USER app
ENV TRADINGBOT_PUBLIC_DEMO=1 TRADINGBOT_DATA_DIR=/data TRADINGBOT_PORT=8080
# Obligatorias por secreto del host: TRADINGBOT_ACCESS_PASSWORD (>=12 car.) y TRADINGBOT_ALLOWED_HOSTS (dominio público)
WORKDIR /app/backend
CMD ["python", "-m", "app", "--host", "0.0.0.0", "--port", "8080"]
