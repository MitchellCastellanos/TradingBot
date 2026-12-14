# Arranca la app local en http://127.0.0.1:8765 (solo loopback). Datos en %LOCALAPPDATA%\TradingBot (fuera de Git).
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..\backend")
& .\.venv\Scripts\python -m app @args
