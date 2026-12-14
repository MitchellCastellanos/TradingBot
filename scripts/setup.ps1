# Instalación desde cero (Windows PowerShell). Requiere Python 3.11+ y Node 20+.
$ErrorActionPreference = "Stop"
Set-Location (Join-Path $PSScriptRoot "..")
python -m venv backend\.venv
backend\.venv\Scripts\pip install -r backend\requirements-dev.txt
Push-Location frontend; npm ci; npm run build; Pop-Location
Push-Location e2e; npm ci; Pop-Location
Write-Host "Listo. Ejecuta: scripts\run.ps1"
