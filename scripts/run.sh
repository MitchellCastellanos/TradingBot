#!/usr/bin/env bash
# Arranca la app local en http://127.0.0.1:8765 (solo loopback). Los datos viven en ~/.tradingbot (fuera de Git).
set -euo pipefail
cd "$(dirname "$0")/../backend"
exec .venv/bin/python -m app "$@"
