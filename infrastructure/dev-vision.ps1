<#
.SYNOPSIS
  Inicia el servicio de visión en http://127.0.0.1:8010 (Ctrl+C para detenerlo).
  No enciende ninguna cámara hasta que se inicia una captura desde la aplicación.
#>
param([ValidateSet('auto', 'cuda', 'cpu')][string]$Device)

$ErrorActionPreference = 'Stop'
$vision = Join-Path (Split-Path -Parent $PSScriptRoot) 'services\vision'
$python = Join-Path $vision '.venv\Scripts\python.exe'
if (-not (Test-Path $python)) { throw 'Falta el entorno de la visión. Ejecuta antes .\infrastructure\setup.ps1' }
if ($Device) { $env:VISION_DEVICE = $Device }
Push-Location $vision
try { & $python -m app } finally { Pop-Location }
exit $LASTEXITCODE
