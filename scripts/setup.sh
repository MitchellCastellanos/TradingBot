#!/usr/bin/env bash
# Instalación desde cero (macOS/Linux). Requiere Python 3.11+ y Node 20+.
set -euo pipefail
cd "$(dirname "$0")/.."
python3 -m venv backend/.venv
backend/.venv/bin/pip install -r backend/requirements-dev.txt
(cd frontend && npm ci && npm run build)
(cd e2e && npm ci)
echo "Listo. Ejecuta: scripts/run.sh"
