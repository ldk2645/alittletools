function Get-JournalShellArguments([string]$BuildRoot, [string]$Icon) {
    $sdk = $env:JOURNAL_WEBVIEW2_SDK_DIR
    if (!$sdk) {
        $sdk = Join-Path $BuildRoot 'wv2'
        [void][IO.Directory]::CreateDirectory($sdk)
        $pkg = Join-Path $sdk 'sdk.zip'
        if (!(Test-Path -LiteralPath $pkg)) {
            & curl.exe -fsSL -o ($pkg + '.part') 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg'
            if ($LASTEXITCODE) { throw 'WebView2 SDK download failed.' }
            Move-Item -LiteralPath ($pkg + '.part') -Destination $pkg
        }
        Add-Type -AssemblyName System.IO.Compression.FileSystem
        $zip = [IO.Compression.ZipFile]::OpenRead($pkg)
        try {
            foreach ($name in @('lib/net462/Microsoft.Web.WebView2.Core.dll','lib/net462/Microsoft.Web.WebView2.WinForms.dll','runtimes/win-x64/native/WebView2Loader.dll')) {
                [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry($name),(Join-Path $sdk ([IO.Path]::GetFileName($name))),$true)
            }
        } finally { $zip.Dispose() }
    }
    foreach ($name in @('Microsoft.Web.WebView2.Core.dll','Microsoft.Web.WebView2.WinForms.dll','WebView2Loader.dll')) {
        $file = Join-Path $sdk $name
        if (!(Test-Path -LiteralPath $file)) { throw "Missing $file" }
        '/resource:' + $file + ',' + $name
        if ($name -ne 'WebView2Loader.dll') { '/reference:' + $file }
    }
    '/win32icon:' + $Icon
    Join-Path $PSScriptRoot 'WindowState.cs'
    Join-Path $PSScriptRoot 'BusinessWindow.cs'
    Join-Path $PSScriptRoot 'WorkspaceData.cs'
}
