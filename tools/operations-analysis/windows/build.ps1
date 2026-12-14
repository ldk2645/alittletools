param([string]$OutputPath)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$version = (Get-Content -Raw -Encoding UTF8 (Join-Path $projectRoot 'package.json') | ConvertFrom-Json).version
if (-not $OutputPath) { $OutputPath = Join-Path $projectRoot ('.runtime\operations-analysis-' + $version + '-win-x64.exe') }
$OutputPath = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputPath)
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The Windows x64 .NET Framework compiler is required.' }
& node (Join-Path $PSScriptRoot 'package.mjs')
if ($LASTEXITCODE -ne 0) { throw 'Payload build failed.' }
$build = Join-Path $projectRoot '.runtime'
[void][IO.Directory]::CreateDirectory((Split-Path -Parent $OutputPath))
$arguments = @(
    '/nologo', '/target:winexe', '/platform:x64', '/optimize+', '/codepage:65001',
    ('/out:' + $OutputPath), ('/win32manifest:' + (Join-Path $PSScriptRoot 'app.manifest')),
    ('/resource:' + (Join-Path $build 'payload.zip') + ',payload.zip'),
    '/reference:System.Windows.Forms.dll', '/reference:System.Drawing.dll','/reference:System.Web.Extensions.dll',
    '/reference:System.IO.Compression.dll', '/reference:System.IO.Compression.FileSystem.dll',
    (Join-Path $PSScriptRoot 'Launcher.cs'), (Join-Path $build 'BuildInfo.cs')
)
$shared = Join-Path $projectRoot 'windows'
. (Join-Path $shared 'shell/Sdk.ps1')
$arguments += Get-JournalShellArguments (Join-Path $projectRoot '.runtime') (Join-Path $shared 'analysis.ico')
& $compiler @arguments
if ($LASTEXITCODE -ne 0) { throw 'EXE compilation failed.' }
$file = [IO.File]::OpenRead($OutputPath)
$sha = [Security.Cryptography.SHA256]::Create()
try {
    $digest = [BitConverter]::ToString($sha.ComputeHash($file)).Replace('-', '').ToLowerInvariant()
    Write-Output "EXE: $OutputPath"
    Write-Output "SHA256: $digest"
} finally {
    $file.Dispose()
    $sha.Dispose()
}

