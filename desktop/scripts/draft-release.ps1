# Create a draft prerelease only; never publish automatically.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
$desktop = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$repo = (Resolve-Path (Join-Path $desktop '..')).Path
$version = (Get-Content -LiteralPath (Join-Path $desktop 'package.json') -Raw | ConvertFrom-Json).version
$out = Join-Path $desktop 'src-tauri\target\release\portable'
$tag = "rclipgui-v$version"
$assets = @("RclipGUI-$version-x64-portable.exe","RclipGUI-$version-x64-setup.exe","SHA256SUMS.txt")
foreach ($name in $assets) {
    if (-not (Test-Path -LiteralPath (Join-Path $out $name) -PathType Leaf)) { throw "Missing $name. Run npm run release:build." }
}
$expected = Get-Content -LiteralPath (Join-Path $out 'SHA256SUMS.txt')
foreach ($name in $assets[0..1]) {
    $actual = (Get-FileHash -LiteralPath (Join-Path $out $name) -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($expected -notcontains "$actual  $name") { throw "Checksum mismatch: $name" }
}
Push-Location $repo
try {
    git fetch origin main
    if ($LASTEXITCODE -ne 0) { throw 'Could not fetch origin/main.' }
    $head = (git rev-parse HEAD).Trim()
    $remote = (git rev-parse origin/main).Trim()
    if ($head -ne $remote) { throw 'Build and prepare the release from the current origin/main commit.' }
    gh auth status
    if ($LASTEXITCODE -ne 0) { throw 'Authenticate the GitHub CLI using gh auth login.' }
    $paths = @($assets | ForEach-Object { Join-Path $out $_ })
    gh release create $tag @paths --repo neosoda/rclip --target $head --title "RclipGUI $version - Windows x64" --notes-file (Join-Path $desktop 'RELEASE_NOTES.md') --draft --prerelease
    if ($LASTEXITCODE -ne 0) { throw 'Draft release creation failed; check if the tag or draft already exists.' }
} finally { Pop-Location }
