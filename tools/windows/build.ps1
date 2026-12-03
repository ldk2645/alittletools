param([string]$OutputPath, [switch]$ReusePayload)
$ErrorActionPreference = 'Stop'
$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
Set-Location -LiteralPath $projectRoot
if (-not $OutputPath) { $OutputPath = Join-Path (Split-Path -Parent $projectRoot) 'Excel透视工作台_v1.3.0.exe' }
$OutputPath = [System.IO.Path]::GetFullPath($OutputPath)
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The Windows .NET Framework C# compiler is required for this build.' }
if (-not $ReusePayload) { & node (Join-Path $PSScriptRoot 'build-payload.mjs') }
if (-not $ReusePayload -and $LASTEXITCODE -ne 0) { throw 'Payload build failed.' }
$buildRoot = Join-Path $projectRoot '.runtime\exe-build'
Add-Type -AssemblyName System.Drawing
$bitmap = New-Object System.Drawing.Bitmap(64,64)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
$graphics.Clear([System.Drawing.Color]::FromArgb(33,115,70))
$font = New-Object System.Drawing.Font('Segoe UI', 40, [System.Drawing.FontStyle]::Bold)
$brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::White)
$graphics.DrawString('J', $font, $brush, [single]10, [single]0)
$icon = [System.Drawing.Icon]::FromHandle($bitmap.GetHicon())
$iconFile = Join-Path $buildRoot 'app.ico'
$iconStream = [System.IO.File]::Create($iconFile)
try { $icon.Save($iconStream) } finally { $iconStream.Dispose(); $graphics.Dispose(); $font.Dispose(); $brush.Dispose(); $bitmap.Dispose() }
$arguments = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',('/out:' + $OutputPath),('/win32icon:' + $iconFile),('/win32manifest:' + (Join-Path $PSScriptRoot 'app.manifest')),('/resource:' + (Join-Path $buildRoot 'payload.zip') + ',payload.zip'),'/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll','/reference:System.IO.Compression.dll','/reference:System.IO.Compression.FileSystem.dll','/reference:System.Web.Extensions.dll',(Join-Path $PSScriptRoot 'Launcher.cs'),(Join-Path $buildRoot 'BuildInfo.cs'))
& $compiler @arguments
if ($LASTEXITCODE -ne 0) { throw 'EXE compilation failed.' }
$binary = Get-Item -LiteralPath $OutputPath
Write-Host ('EXE ready: ' + $binary.FullName)
Write-Host ('Size: ' + [Math]::Round($binary.Length / 1MB, 1) + ' MB')
