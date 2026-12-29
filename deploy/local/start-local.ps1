param(
  [int]$Port = 8080,
  [switch]$Tunnel,
  [string]$Token = ""
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..\..")
$ServerPy = Join-Path $RepoRoot "backend\server.py"

if (-not (Get-Command python -ErrorAction SilentlyContinue)) {
  Write-Error "Python 3.10+ is required. Install it from https://python.org or via: winget install Python.Python.3.12"
}

$Adb = Get-Command adb -ErrorAction SilentlyContinue
if (-not $Adb) {
  Write-Host "[!] adb not found on PATH. Preview Mode works, or install Android Platform Tools:" -ForegroundColor Yellow
  Write-Host "    winget install Google.PlatformTools" -ForegroundColor Yellow
}

if ($Tunnel -and -not $Token) {
  $Token = [System.Guid]::NewGuid().ToString("N")
  Write-Host "[Security] Generated BRIDGE_TOKEN for public tunnel: $Token" -ForegroundColor Cyan
}

if ($Token) {
  $env:BRIDGE_TOKEN = $Token
}

$env:PORT = "$Port"
$env:HOST = "127.0.0.1"

$TunnelProc = $null
if ($Tunnel) {
  if (Get-Command cloudflared -ErrorAction SilentlyContinue) {
    Write-Host "==> Starting free Cloudflare Quick Tunnel to http://127.0.0.1:$Port ..." -ForegroundColor Green
    $TunnelProc = Start-Process -FilePath "cloudflared" -ArgumentList @("tunnel", "--url", "http://127.0.0.1:$Port") -PassThru -NoNewWindow
  } else {
    Write-Host "[!] cloudflared not found. Install free tunnel CLI via: winget install Cloudflare.cloudflared" -ForegroundColor Yellow
  }
}

try {
  Write-Host "==> Starting CloudDroid Bridge at http://127.0.0.1:$Port ..." -ForegroundColor Green
  python $ServerPy --host 127.0.0.1 --port $Port
} finally {
  if ($TunnelProc -and -not $TunnelProc.HasExited) {
    Stop-Process -Id $TunnelProc.Id -Force -ErrorAction SilentlyContinue
  }
}