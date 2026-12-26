<#
.SYNOPSIS
  Inicia la API, la visión y la página. Al salir (Ctrl+C) detiene lo que inició.
.EXAMPLE
  .\infrastructure\dev-all.ps1              # con SQLite
  .\infrastructure\dev-all.ps1 -Database    # con PostgreSQL en Docker
  .\infrastructure\dev-all.ps1 -NoWeb       # solo los servicios de Python
#>
param([switch]$Database, [switch]$NoVision, [switch]$NoWeb)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$children = New-Object System.Collections.ArrayList

function Test-PortBusy([int]$Port) {
    [bool](Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)
}

# La página puede estar abierta desde antes (por ejemplo, con «pnpm dev»): en ese caso se aprovecha.
function Test-OwnPage {
    try {
        (Invoke-WebRequest -Uri 'http://127.0.0.1:5173' -UseBasicParsing -TimeoutSec 4).Content -match '<title>NachOS Smart Parking</title>'
    } catch { $false }
}

function Start-Child([string]$Name, [string]$Program, [string[]]$Arguments, [string]$Folder, [int]$Port) {
    if (Test-PortBusy $Port) { throw "El puerto $Port está ocupado: no se puede iniciar $Name." }
    $process = Start-Process -FilePath $Program -ArgumentList $Arguments -WorkingDirectory $Folder -NoNewWindow -PassThru
    $null = $process.Handle  # sin esto, ExitCode queda vacío al terminar
    $null = $children.Add([pscustomobject]@{ Name = $Name; Process = $process })
}

function Wait-Service([string]$Name, [string]$Url) {
    $limit = (Get-Date).AddSeconds(60)
    while ((Get-Date) -lt $limit) {
        if ($children | Where-Object { $_.Name -eq $Name -and $_.Process.HasExited }) { throw "$Name se cerró al iniciar." }
        try {
            $null = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 2
            return
        } catch { Start-Sleep -Milliseconds 400 }
    }
    throw "$Name no respondió a tiempo."
}

$startedDatabase = $false
try {
    foreach ($folder in @('apps\api') + $(if ($NoVision) { @() } else { @('services\vision') })) {
        if (-not (Test-Path (Join-Path $root "$folder\.venv\Scripts\python.exe"))) {
            throw 'Faltan los entornos de Python. Ejecuta antes .\infrastructure\setup.ps1'
        }
    }
    # Se comprueba todo antes de iniciar nada, para no dejar el sistema a medias.
    $reusePage = (-not $NoWeb) -and (Test-PortBusy 5173) -and (Test-OwnPage)
    $needed = @(8000) + $(if ($NoVision) { @() } else { @(8010) }) + $(if ($NoWeb -or $reusePage) { @() } else { @(5173) })
    $busy = @($needed | Where-Object { Test-PortBusy $_ })
    if ($busy) { throw "Puertos ocupados: $($busy -join ', '). Cierra el programa que los usa y vuelve a intentarlo." }
    if ($Database) {
        $running = docker compose --project-directory $root ps --status running --quiet db
        if ($LASTEXITCODE -ne 0) { throw 'Docker no está disponible. Abre Docker Desktop o quita -Database.' }
        docker compose --project-directory $root up --detach --wait db
        if ($LASTEXITCODE -ne 0) { throw 'No se pudo iniciar PostgreSQL.' }
        $startedDatabase = -not $running
        $address = docker compose --project-directory $root config --format json | ConvertFrom-Json
        $db = $address.services.db
        $env:DATABASE_URL = 'postgresql://{0}:{1}@127.0.0.1:{2}/{3}' -f $db.environment.POSTGRES_USER,
            [uri]::EscapeDataString($db.environment.POSTGRES_PASSWORD), $db.ports[0].published, $db.environment.POSTGRES_DB
    }

    $api = Join-Path $root 'apps\api'
    Start-Child 'La API' (Join-Path $api '.venv\Scripts\python.exe') @('-m', 'app') $api 8000
    Wait-Service 'La API' 'http://127.0.0.1:8000/api/v1/health'
    if (-not $NoVision) {
        $vision = Join-Path $root 'services\vision'
        Start-Child 'La visión' (Join-Path $vision '.venv\Scripts\python.exe') @('-m', 'app') $vision 8010
        Wait-Service 'La visión' 'http://127.0.0.1:8010/health'
    }
    if ($reusePage) {
        Write-Host 'La página ya estaba abierta: se usa la misma.'
    } elseif (-not $NoWeb) {
        Start-Child 'La página' 'cmd.exe' @('/d', '/c', 'pnpm dev') $root 5173
    }

    Write-Host ''
    Write-Host 'API:     http://127.0.0.1:8000/docs'
    if (-not $NoVision) { Write-Host 'Visión:  http://127.0.0.1:8010/docs' }
    if (-not $NoWeb) { Write-Host 'Página:  http://127.0.0.1:5173' }
    Write-Host 'Ctrl+C para detener todo.'

    while ($true) {
        $finished = $children | Where-Object { $_.Process.HasExited } | Select-Object -First 1
        if ($finished) { throw "$($finished.Name) se cerró (código $($finished.Process.ExitCode))." }
        Start-Sleep -Seconds 1
    }
} finally {
    foreach ($child in $children) {
        if (-not $child.Process.HasExited) {
            # Al pulsar Ctrl+C los servicios ya se están cerrando: se les deja terminar.
            if (-not $child.Process.WaitForExit(4000)) {
                & taskkill.exe /PID $child.Process.Id /T /F *> $null
            }
        }
    }
    if ($startedDatabase) { docker compose --project-directory $root stop db }
}
