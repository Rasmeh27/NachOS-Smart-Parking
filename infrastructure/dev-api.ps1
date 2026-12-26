<#
.SYNOPSIS
  Inicia la API en http://127.0.0.1:8000 (Ctrl+C para detenerla).
#>
$ErrorActionPreference = 'Stop'
$api = Join-Path (Split-Path -Parent $PSScriptRoot) 'apps\api'
$python = Join-Path $api '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) { throw 'Falta el entorno de la API. Ejecuta antes .\infrastructure\setup.ps1' }
Push-Location $api
try { & $python -m app } finally { Pop-Location }
exit $LASTEXITCODE
