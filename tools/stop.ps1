$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeFile = Join-Path $projectRoot '.runtime\server.json'
if (-not (Test-Path -LiteralPath $runtimeFile)) { Write-Host 'The workbench is not running.'; exit 0 }
$runtime = Get-Content -LiteralPath $runtimeFile -Raw | ConvertFrom-Json
$targetProcess = Get-Process -Id ([int]$runtime.pid) -ErrorAction SilentlyContinue
$verified = $false
try {
  $health = Invoke-RestMethod -Uri ($runtime.url + '/api/health') -TimeoutSec 3
  $verified = $health.app -eq 'journal-pivot-workbench' -and $health.pid -eq $runtime.pid
} catch { }
if ($targetProcess -and $targetProcess.ProcessName -eq 'node' -and $verified) {
  Stop-Process -Id $targetProcess.Id
  Write-Host 'Workbench stopped. Unsaved in-memory uploads have been cleared.'
} elseif ($targetProcess) { Write-Host 'The process identity does not match. Nothing was stopped.'; exit 1 }
Remove-Item -LiteralPath $runtimeFile -Force
