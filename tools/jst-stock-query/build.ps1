param(
    [string]$SdkPackage,
    [string]$OutputDirectory = (Join-Path $PSScriptRoot 'dist')
)
$ErrorActionPreference = 'Stop'
$version = '1.0.0'
$sdkVersion = '1.0.2903.40'
$compiler = Join-Path $env:WINDIR 'Microsoft.NET\Framework64\v4.0.30319\csc.exe'
if (-not (Test-Path -LiteralPath $compiler)) { throw 'The Windows .NET Framework C# compiler is required.' }
$buildRoot = New-Item -ItemType Directory -Force (Join-Path $PSScriptRoot 'dist\build')
$output = New-Item -ItemType Directory -Force $OutputDirectory
if (-not $SdkPackage) {
    $SdkPackage = Join-Path $buildRoot.FullName 'webview2.nupkg'
    if (-not (Test-Path -LiteralPath $SdkPackage)) {
        $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$sdkVersion/microsoft.web.webview2.$sdkVersion.nupkg"
        & curl.exe --fail --location --silent --show-error --output $SdkPackage $url
        if ($LASTEXITCODE -ne 0) { throw 'Unable to download the Microsoft WebView2 SDK.' }
    }
}
Add-Type -AssemblyName System.IO.Compression.FileSystem
$sdk = [IO.Compression.ZipFile]::OpenRead((Resolve-Path -LiteralPath $SdkPackage).Path)
try {
    $files = @{
        'Core' = 'lib/net462/Microsoft.Web.WebView2.Core.dll'
        'WinForms' = 'lib/net462/Microsoft.Web.WebView2.WinForms.dll'
        'Loader' = 'runtimes/win-x64/native/WebView2Loader.dll'
    }
    $arguments = @('/nologo','/target:winexe','/platform:x64','/optimize+','/codepage:65001',
        ('/out:' + (Join-Path $output.FullName "JstStockQuery-v$version.exe")),
        ('/win32manifest:' + (Join-Path $PSScriptRoot 'app.manifest')),
        ('/resource:' + (Join-Path $PSScriptRoot 'stock-query.user.js') + ',stock-query.user.js'),
        '/reference:System.Windows.Forms.dll','/reference:System.Drawing.dll',
        '/reference:System.Web.Extensions.dll','/reference:System.Security.dll')
    foreach ($kind in @('Core', 'WinForms', 'Loader')) {
        $entry = $sdk.GetEntry($files[$kind])
        if (-not $entry) { throw "Missing WebView2 SDK file: $($files[$kind])" }
        $file = Join-Path $buildRoot.FullName ([IO.Path]::GetFileName($entry.FullName))
        [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $file, $true)
        $arguments += '/resource:' + $file + ',' + [IO.Path]::GetFileName($file)
        if ($kind -ne 'Loader') { $arguments += '/reference:' + $file }
    }
    $arguments += (Join-Path $PSScriptRoot 'Desktop.cs')
    $arguments += (Join-Path $PSScriptRoot 'WorkbenchLogin.cs')
    & $compiler @arguments
    if ($LASTEXITCODE -ne 0) { throw 'EXE compilation failed.' }
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'stock-query.user.js') -Destination $output.FullName
    Get-ChildItem -LiteralPath $output.FullName -File | Select-Object Name, Length
} finally {
    $sdk.Dispose()
}
