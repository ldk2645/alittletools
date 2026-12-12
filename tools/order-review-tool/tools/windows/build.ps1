param([string]$OutputPath, [switch]$ReusePayload)
$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
Set-Location -LiteralPath $projectRoot
$version = (Get-Content -Raw -Encoding UTF8 (Join-Path $projectRoot 'package.json') | ConvertFrom-Json).version
if (-not $OutputPath) { $OutputPath = Join-Path $projectRoot ('.runtime\Excel审单工作台_v' + $version + '.exe') }
$OutputPath = [System.IO.Path]::GetFullPath($OutputPath)
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The Windows .NET Framework C# compiler is required for this build.' }
if (-not $ReusePayload) { & node (Join-Path $PSScriptRoot 'build-payload.mjs') }
if (-not $ReusePayload -and $LASTEXITCODE -ne 0) { throw 'Payload build failed.' }
$buildRoot = Join-Path $projectRoot '.runtime\exe-build'
$arguments = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',('/out:' + $OutputPath),('/win32manifest:' + (Join-Path $PSScriptRoot 'app.manifest')),('/resource:' + (Join-Path $buildRoot 'payload.zip') + ',payload.zip'),'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll','/reference:System.Web.Extensions.dll',(Join-Path $PSScriptRoot 'Launcher.cs'),(Join-Path $buildRoot 'BuildInfo.cs'))
$shared = Join-Path $projectRoot '../../shared-ui'
. (Join-Path $shared 'windows/Sdk.ps1')
$arguments += Get-JournalShellArguments (Join-Path $projectRoot '.runtime') (Join-Path $shared 'icons/review.ico')
& $compiler @arguments
if ($LASTEXITCODE -ne 0) { throw 'EXE compilation failed.' }
$binary = Get-Item -LiteralPath $OutputPath
Write-Host ('EXE ready: ' + $binary.FullName)
Write-Host ('Size: ' + [Math]::Round($binary.Length / 1MB, 1) + ' MB')
