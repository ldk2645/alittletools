param([switch]$NoBrowser)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $projectRoot
try {
  $nodeCommand = Get-Command node -ErrorAction Stop
  $nodeMajor = [int]((& $nodeCommand.Source --version) -replace '^v(\d+).*$', '$1')
  if ($nodeMajor -lt 20) { throw 'Node.js 20 or newer is required. Install the LTS version from https://nodejs.org/' }
  if (-not (Test-Path -LiteralPath 'node_modules\exceljs\package.json')) {
    Write-Host 'Installing project dependencies. Internet is required only for this step.'
    $npmArgs = @('install', '--no-fund', '--no-audit', '--cache', '.runtime/npm-cache', '--fetch-retries=1', '--fetch-timeout=30000')
    $proxySettings = Get-ItemProperty -LiteralPath 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings' -ErrorAction SilentlyContinue
    if ($proxySettings.ProxyEnable -eq 1 -and $proxySettings.ProxyServer -match '^127\.0\.0\.1:\d+$') { $npmArgs += @('--proxy', ('http://' + $proxySettings.ProxyServer)) }
    & npm.cmd @npmArgs
    if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed. Check the network and run this launcher again.' }
  }
  $runtimeFile = Join-Path $projectRoot '.runtime\server.json'
  if (Test-Path -LiteralPath $runtimeFile) {
    $existing = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json
    try {
      $health = Invoke-RestMethod -Uri ($existing.url + '/api/health') -TimeoutSec 2
      if ($health.app -eq 'journal-pivot-workbench' -and $health.pid -eq $existing.pid) {
        Write-Host ('Already running: ' + $existing.url)
        if (-not $NoBrowser) { Start-Process $existing.url }
        exit 0
      }
    } catch { }
    Remove-Item -LiteralPath $runtimeFile -Force
  }
  New-Item -ItemType Directory -Path '.runtime' -Force | Out-Null
  $serverPath = Join-Path $projectRoot 'server.js'
  $process = Start-Process -FilePath $nodeCommand.Source -ArgumentList @(('"' + $serverPath + '"')) -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $projectRoot '.runtime\server.log') -RedirectStandardError (Join-Path $projectRoot '.runtime\server-error.log')
  for ($attempt = 0; $attempt -lt 50; $attempt++) {
    Start-Sleep -Milliseconds 200
    if ($process.HasExited) { throw 'The server stopped unexpectedly. See .runtime/server-error.log.' }
    if (Test-Path -LiteralPath $runtimeFile) {
      $runtime = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json
      $health = Invoke-RestMethod -Uri ($runtime.url + '/api/health') -TimeoutSec 2
      if ($health.app -eq 'journal-pivot-workbench' -and $health.pid -eq $process.Id) {
        Write-Host ('Started: ' + $runtime.url)
        if (-not $NoBrowser) { Start-Process $runtime.url }
        exit 0
      }
    }
  }
  throw 'Startup timed out. See .runtime/server-error.log.'
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  Write-Host 'Press Enter to close.'
  if (-not $NoBrowser) { Read-Host | Out-Null }
  exit 1
}
