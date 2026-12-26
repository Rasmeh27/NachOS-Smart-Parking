<#
.SYNOPSIS
  Prepara los servicios de Python: entornos, dependencias y modelo de detección.
.EXAMPLE
  .\infrastructure\setup.ps1          # detecta si hay una GPU NVIDIA
  .\infrastructure\setup.ps1 -Cpu     # instalación ligera, sin CUDA
  .\infrastructure\setup.ps1 -Gpu     # fuerza la instalación con CUDA (unos 3 GB)
#>
param([switch]$Gpu, [switch]$Cpu, [switch]$Dev)

$ErrorActionPreference = 'Stop'
if ($Gpu -and $Cpu) { throw 'Elige solo una opción: -Gpu o -Cpu.' }
$root = Split-Path -Parent $PSScriptRoot

function Invoke-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Falló: $Program $($Arguments -join ' ')" }
}

function Initialize-Venv([string]$Folder) {
    $python = Join-Path $Folder '.venv\Scripts\python.exe'
    if (-not (Test-Path $python)) {
        Write-Host "Creando el entorno de $Folder"
        Invoke-Checked 'python' @('-m', 'venv', (Join-Path $Folder '.venv'))
    }
    return $python
}

function Install-Package([string]$Python, [string[]]$Arguments) {
    Invoke-Checked $Python (@('-m', 'pip', 'install', '--quiet', '--disable-pip-version-check') + $Arguments)
}

$version = & python -c "import sys; print('%d.%d' % sys.version_info[:2])"
if ($LASTEXITCODE -ne 0) { throw 'No se encontró Python. Instala Python 3.12 y vuelve a intentarlo.' }
if ([version]$version -lt [version]'3.12') { throw "Hace falta Python 3.12 o posterior (hay $version)." }

if (-not $Gpu -and -not $Cpu) {
    $Gpu = [bool](Get-Command 'nvidia-smi' -ErrorAction SilentlyContinue)
}

$api = Join-Path $root 'apps\api'
$apiPython = Initialize-Venv $api
Write-Host 'Instalando la API'
$apiFile = if ($Dev) { 'requirements-dev.txt' } else { 'requirements.txt' }
Install-Package $apiPython @('-r', (Join-Path $api $apiFile))

$vision = Join-Path $root 'services\vision'
$visionPython = Initialize-Venv $vision
if ($Gpu) {
    Write-Host 'Instalando la visión con CUDA (la primera descarga es grande)'
    $unwanted, $visionFile = 'onnxruntime', 'requirements-gpu.txt'
} else {
    Write-Host 'Instalando la visión para CPU'
    $unwanted, $visionFile = 'onnxruntime-gpu', 'requirements.txt'
}
# Las dos variantes de ONNX Runtime comparten archivos: solo puede quedar una.
$installed = & $visionPython -m pip list --disable-pip-version-check --format freeze
if ($installed | Where-Object { $_ -like "$unwanted==*" }) {
    Invoke-Checked $visionPython @('-m', 'pip', 'uninstall', '--quiet', '--yes', 'onnxruntime', 'onnxruntime-gpu')
}
Install-Package $visionPython @('-r', (Join-Path $vision $visionFile))
if ($Dev) { Install-Package $visionPython @('-r', (Join-Path $vision 'requirements-dev.txt')) }

Push-Location $vision
try { Invoke-Checked $visionPython @('-m', 'scripts.download_model') } finally { Pop-Location }

Write-Host ''
Write-Host 'Listo. Para iniciar todo: .\infrastructure\dev-all.ps1'
