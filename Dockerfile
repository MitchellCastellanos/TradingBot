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
# El volumen de Fly se monta como root y tapa el chown anterior: el arranque lo corrige y luego baja privilegios.
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN sed -i "s/\r$//" /usr/local/bin/docker-entrypoint.sh && chmod 0755 /usr/local/bin/docker-entrypoint.sh
ENV TRADINGBOT_PUBLIC_DEMO=1 TRADINGBOT_DATA_DIR=/data TRADINGBOT_PORT=8080
# Obligatorias por secreto del host: TRADINGBOT_ACCESS_PASSWORD (>=12 car.) y TRADINGBOT_ALLOWED_HOSTS (dominio público)
WORKDIR /app/backend
ENTRYPOINT ["/usr/local/bin/docker-entrypoint.sh"]
CMD ["python", "-m", "app", "--host", "0.0.0.0", "--port", "8080"]
