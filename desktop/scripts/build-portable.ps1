# One Windows x64 build for both portable and installed editions.
param([switch]$WithInstaller,[switch]$InstallerOnly)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT' -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') { throw 'Windows x64 build required.' }
$desktop = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$tauri = Join-Path $desktop 'src-tauri'
$cache = Join-Path $tauri '.payload-cache'
$out = Join-Path $tauri 'target\release\portable'
$stage = Join-Path $cache 'portable-stage'
$target = Join-Path $tauri 'target'
$triple = 'x86_64-pc-windows-msvc'
$launcherTarget = Join-Path $cache 'launcher-target'
New-Item -ItemType Directory -Force -Path $cache,$out | Out-Null
if ($WithInstaller -or $InstallerOnly) {
    $nsis = Get-Command makensis.exe -ErrorAction SilentlyContinue
    $nsisExe = if ($nsis) { $nsis.Source } else {
        @(
            (Join-Path $env:LOCALAPPDATA 'tauri\NSIS\makensis.exe'),
            (Join-Path $env:ProgramFiles 'NSIS\makensis.exe'),
            (Join-Path ${env:ProgramFiles(x86)} 'NSIS\makensis.exe')
        ) | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    }
    if (-not $nsisExe) { throw 'NSIS is needed only to build the installer. Run: winget install --id NSIS.NSIS -e' }
}
if (Test-Path -LiteralPath $stage) { Remove-Item -LiteralPath $stage -Force -Recurse }
New-Item -ItemType Directory -Path $stage | Out-Null
$version = (Get-Content -LiteralPath (Join-Path $desktop 'package.json') -Raw | ConvertFrom-Json).version
# Microsoft Fixed Version x64, pinned to the official catalog entry verified at authoring.
# Update regularly: unlike Evergreen, this runtime does not update itself.
$webVersion = '159.0.4402.78'
$url = 'https://msedge.sf.dl.delivery.mp.microsoft.com/filestreamingservice/files/bedba21e-005c-4139-81c2-3d01146d4940/Microsoft.WebView2.FixedVersionRuntime.159.0.4402.78.x64.cab'
$cab = Join-Path $cache "Microsoft.WebView2.FixedVersionRuntime.$webVersion.x64.cab"
$web = Join-Path $cache "webview2-$webVersion"
if (-not (Test-Path -LiteralPath (Join-Path $web 'msedgewebview2.exe'))) {
    if (-not (Test-Path -LiteralPath $cab)) {
        $ProgressPreference = 'SilentlyContinue'
        [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
        Write-Host "Downloading Microsoft WebView2 Fixed Version $webVersion"
        try {
            Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile "$cab.partial"
            Move-Item -LiteralPath "$cab.partial" -Destination $cab -Force
        } finally { Remove-Item -LiteralPath "$cab.partial" -Force -ErrorAction SilentlyContinue }
    }
    $unpack = Join-Path $cache 'webview2-unpack'
    if (Test-Path -LiteralPath $unpack) { Remove-Item -LiteralPath $unpack -Recurse -Force }
    New-Item -ItemType Directory -Path $unpack | Out-Null
    & "$env:SystemRoot\System32\expand.exe" $cab '-F:*' $unpack | Out-Null
    if ($LASTEXITCODE -ne 0) { throw 'WebView2 CAB extraction failed.' }
    $binaries = @(Get-ChildItem -LiteralPath $unpack -Recurse -File -Filter 'msedgewebview2.exe')
    if ($binaries.Count -ne 1) { throw 'Unexpected WebView2 CAB layout.' }
    $sig = Get-AuthenticodeSignature -FilePath $binaries[0].FullName
    if ($sig.Status -ne 'Valid' -or $sig.SignerCertificate.Subject -notmatch 'Microsoft Corporation') { throw 'WebView2 publisher signature validation failed.' }
    if (Test-Path -LiteralPath $web) { Remove-Item -LiteralPath $web -Recurse -Force }
    Copy-Item -LiteralPath $binaries[0].Directory.FullName -Destination $web -Recurse
    Remove-Item -LiteralPath $unpack -Recurse -Force
}
$signature = Get-AuthenticodeSignature -FilePath (Join-Path $web 'msedgewebview2.exe')
if ($signature.Status -ne 'Valid' -or $signature.SignerCertificate.Subject -notmatch 'Microsoft Corporation') { throw 'Cached WebView2 signature invalid.' }
Copy-Item -LiteralPath $web -Destination (Join-Path $stage 'webview2') -Recurse
# Existing Tauri frontend assets include the local translation runtime and weights.
Push-Location $desktop
try {
    $oldTarget = $env:CARGO_TARGET_DIR
    $env:CARGO_TARGET_DIR = $target
    try {
        npm run tauri build -- --no-bundle --target $triple
        if ($LASTEXITCODE -ne 0) { throw 'RclipGUI build failed.' }
    } finally { $env:CARGO_TARGET_DIR = $oldTarget }
    $release = Join-Path $target "$triple\release"
    $gui = @('RclipGUI.exe','rclipgui-desktop.exe','neoclip-desktop.exe') | ForEach-Object { Join-Path $release $_ } | Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } | Select-Object -First 1
    if (-not $gui) { throw "Compiled GUI not found in $release" }
    Copy-Item -LiteralPath $gui -Destination (Join-Path $stage 'RclipGUI-app.exe') -Force
    Copy-Item -LiteralPath (Join-Path $tauri 'payload') -Destination (Join-Path $stage 'payload') -Recurse
    Get-ChildItem -LiteralPath (Join-Path $stage 'payload\engine') -File -Filter '*.dll' | Where-Object { $_.Name -match '^(vcruntime|msvcp|concrt|vcomp)' } | Copy-Item -Destination $stage -Force
    Get-ChildItem -LiteralPath $release -File -Filter 'WebView2Loader.dll' | Copy-Item -Destination $stage -Force
    Copy-Item -LiteralPath (Join-Path $desktop '..\LICENSE') -Destination (Join-Path $stage 'LICENSE.txt')
    if (-not $InstallerOnly) {
        cargo build --manifest-path (Join-Path $desktop 'portable-launcher\Cargo.toml') --release --target $triple --target-dir $launcherTarget
        if ($LASTEXITCODE -ne 0) { throw 'Portable launcher build failed.' }
    }
} finally { Pop-Location }

$portableExe = Join-Path $out "RclipGUI-$version-x64-portable.exe"
$setupExe = Join-Path $out "RclipGUI-$version-x64-setup.exe"
if (-not $InstallerOnly) {
    $launcher = Join-Path $launcherTarget "$triple\release\rclipgui-launcher.exe"
    $zip = Join-Path $cache 'portable-payload.zip'
    if (Test-Path -LiteralPath $zip) { Remove-Item -LiteralPath $zip -Force }
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Write-Host 'Compressing portable payload...'
    [System.IO.Compression.ZipFile]::CreateFromDirectory($stage,$zip,[System.IO.Compression.CompressionLevel]::Optimal,$false)
    $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
    $hashBytes = [byte[]]@(for ($i=0; $i -lt 64; $i+=2) { [Convert]::ToByte($hash.Substring($i,2),16) })
    $size = [BitConverter]::GetBytes([uint64](Get-Item -LiteralPath $zip).Length)
    $magic = [System.Text.Encoding]::ASCII.GetBytes('RCLIPG01')
    $exe = Join-Path $out "RclipGUI-$version-x64-portable.exe"
    $temp = "$exe.partial"
    if (Test-Path -LiteralPath $temp) { Remove-Item -LiteralPath $temp -Force }
    $stream = [System.IO.File]::Open($temp,[System.IO.FileMode]::CreateNew)
    try {
        foreach ($path in @($launcher,$zip)) {
            $inputStream = [System.IO.File]::OpenRead($path)
            try { $inputStream.CopyTo($stream) } finally { $inputStream.Dispose() }
        }
        $stream.Write($size,0,$size.Length)
        $stream.Write($hashBytes,0,$hashBytes.Length)
        $stream.Write($magic,0,$magic.Length)
        $stream.Flush()
    } finally { $stream.Dispose() }
    Move-Item -LiteralPath $temp -Destination $exe -Force
    Write-Host "Portable pack: $exe"
    Write-Host "SHA-256: $((Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash)"
    Remove-Item -LiteralPath $zip -Force
}
if ($WithInstaller -or $InstallerOnly) {
    $setupTemp = "$setupExe.partial.exe"
    if (Test-Path -LiteralPath $setupTemp) { Remove-Item -LiteralPath $setupTemp -Force }
    Write-Host 'Building offline NSIS installer from the same payload...'
    & $nsisExe "/DVERSION=$version" "/DSTAGE=$stage" "/DOUTPUT=$setupTemp" "/DICON=$(Join-Path $tauri 'icons\icon.ico')" (Join-Path $desktop 'scripts\installer.nsi')
    if ($LASTEXITCODE -ne 0 -or -not (Test-Path -LiteralPath $setupTemp -PathType Leaf)) { throw 'NSIS installer compilation failed.' }
    Move-Item -LiteralPath $setupTemp -Destination $setupExe -Force
    Write-Host "Installer: $setupExe"
    Write-Host "SHA-256: $((Get-FileHash -LiteralPath $setupExe -Algorithm SHA256).Hash)"
}
if ($WithInstaller -and -not $InstallerOnly) {
    $sums = foreach ($file in @($portableExe,$setupExe)) {
        "$((Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLowerInvariant())  $([IO.Path]::GetFileName($file))"
    }
    $sums | Set-Content -LiteralPath (Join-Path $out 'SHA256SUMS.txt') -Encoding ASCII
}
Remove-Item -LiteralPath $stage -Recurse -Force
