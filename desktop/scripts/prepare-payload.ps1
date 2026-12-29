# Windows x64 only. Downloads occur at build time, never on the user's first search.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'NeoClip 0.2 currently supports Windows x64 builds only.'
}
if ($env:TAURI_ENV_TARGET_TRIPLE -and $env:TAURI_ENV_TARGET_TRIPLE -ne 'x86_64-pc-windows-msvc') {
    throw 'Unsupported build target: use x86_64-pc-windows-msvc.'
}
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$root = Join-Path $PSScriptRoot '..\src-tauri'
$payload = Join-Path $root 'payload'
$cache = Join-Path $root '.payload-cache'
$release = 'https://github.com/yurijmikhalevich/rclip/releases/download/v5.1.6'
$revision = '17b9d07433aad73f70d338d8a1c7a4cef83887e0'
$hub = "https://huggingface.co/yurijmikhalevich/rclip-models/resolve/$revision"
New-Item -ItemType Directory -Force -Path $payload,$cache | Out-Null
function Get-PinnedFile([string]$Url,[string]$Target,[string]$Hash = '') {
    New-Item -ItemType Directory -Force -Path (Split-Path -Parent $Target) | Out-Null
    if (Test-Path -LiteralPath $Target -PathType Leaf) {
        if (($Hash -and (Get-FileHash -LiteralPath $Target -Algorithm SHA256).Hash -ieq $Hash) -or (-not $Hash -and (Get-Item -LiteralPath $Target).Length -gt 0)) { return }
    }
    $temp = "$Target.partial"
    Write-Host "Downloading: $Url"
    try {
        Invoke-WebRequest -UseBasicParsing -Uri $Url -OutFile $temp
        if ((Get-Item -LiteralPath $temp).Length -eq 0) { throw "Empty download: $Url" }
        if ($Hash -and (Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ine $Hash) { throw "SHA-256 mismatch: $Url" }
        Move-Item -LiteralPath $temp -Destination $Target -Force
    } finally { Remove-Item -LiteralPath $temp -Force -ErrorAction SilentlyContinue }
}
$archiveName = 'rclip-x86_64-pc-windows-msvc.zip'
$archive = Join-Path $cache $archiveName
Get-PinnedFile "$release/$archiveName" $archive 'a54616a665dbb2ead3591fd12d1b8713d742a1ae6d0d7f80b6fb2d1e579bc52d'
$engine = Join-Path $payload 'engine'
# Refresh the small engine from the verified archive every build.
$expanded = Join-Path $cache 'expanded'
if (Test-Path -LiteralPath $expanded) { Remove-Item -LiteralPath $expanded -Recurse -Force }
Expand-Archive -LiteralPath $archive -DestinationPath $expanded
$binary = @(Get-ChildItem -LiteralPath $expanded -Recurse -File -Filter 'rclip.exe')
if ($binary.Count -ne 1) { throw 'Unexpected rclip archive layout.' }
if (Test-Path -LiteralPath $engine) { Remove-Item -LiteralPath $engine -Recurse -Force }
Copy-Item -LiteralPath $binary[0].Directory.FullName -Destination $engine -Recurse
foreach ($required in @('rclip.exe','LICENSE','THIRD_PARTY_NOTICES.txt')) {
    if (-not (Test-Path -LiteralPath (Join-Path $engine $required) -PathType Leaf)) { throw "Missing engine file: $required" }
}
$version = & (Join-Path $engine 'rclip.exe') --version
if ($LASTEXITCODE -ne 0 -or "$version" -notmatch '5\.1\.6') { throw "Unexpected engine version: $version" }
Get-PinnedFile "$release/LibRaw-0.22.3-source.tar.gz" (Join-Path $engine 'LibRaw-0.22.3-source.tar.gz') 'b0ffce71c665a8cb52f6c20095456da8bd0284893d509d8cddf8133f43cfb03f'
Get-PinnedFile "$release/rclip-x86_64-pc-windows-msvc.cdx.json" (Join-Path $engine 'rclip.cdx.json') 'e92afd25b15cefa89ada8819598dd396a6511c2ea14a7591043f7ae7ed3a51eb'
# Compile the fork's engine: native JSON progress on stderr, no PTY.
# Dependency lockfile and model revision remain identical to upstream 5.1.6.
$repo = (Resolve-Path (Join-Path $PSScriptRoot '..\..')).Path
if (-not (Get-Command cmake -ErrorAction SilentlyContinue)) { throw 'CMake is required to build the bundled rclip engine (winget install Kitware.CMake).' }
if (-not (Get-Command nasm -ErrorAction SilentlyContinue)) { throw 'NASM is required to build rclip (winget install NASM.NASM).' }
Push-Location $repo
try {
    git submodule update --init --depth 1 vendor/libraw
    if ($LASTEXITCODE -ne 0) { throw 'LibRaw submodule initialization failed.' }
    $target = Join-Path $cache 'engine-target'
    $savedFlags = $env:RUSTFLAGS
    try {
        # Match the upstream Windows release's static C/C++ runtime.
        $env:RUSTFLAGS = '-C target-feature=+crt-static'
        cargo build --locked --release --bin rclip --target x86_64-pc-windows-msvc --target-dir $target
        if ($LASTEXITCODE -ne 0) { throw 'Native rclip compilation failed.' }
    } finally { $env:RUSTFLAGS = $savedFlags }
    $built = Join-Path $target 'x86_64-pc-windows-msvc\release\rclip.exe'
    Copy-Item -LiteralPath $built -Destination (Join-Path $engine 'rclip.exe') -Force
    # The upstream SBOM is for the original binary, not this locally compiled fork.
    Move-Item -LiteralPath (Join-Path $engine 'rclip.cdx.json') -Destination (Join-Path $engine 'upstream-5.1.6.cdx.json') -Force
    Set-Content -LiteralPath (Join-Path $engine 'NEOCLIP-BUILD.txt') -Encoding UTF8 -Value @(
        'rclip 5.1.6 built from the NeoClip fork with opt-in structured progress.',
        'Dependencies are pinned by the upstream Cargo.lock; the upstream SBOM is supplied for reference only.',
        "Source revision: $(git rev-parse HEAD)",
        "Executable SHA256: $((Get-FileHash -LiteralPath (Join-Path $engine 'rclip.exe') -Algorithm SHA256).Hash)"
    )
} finally { Pop-Location }
$model = Join-Path $payload 'model'
$files = [ordered]@{
    'ViT-B-32-256-datacomp_s34b_b86k/visual.onnx' = '3f7e6f94e5a34bc7ee8aba84aec0f963f56974ab405fbcd334c8e1c3f832bd2c'
    'ViT-B-32-256-datacomp_s34b_b86k/textual.onnx' = 'ee267cd64f0f77362670ae0140476ed51ee8c5a761d41636e09997f2fdddcacc'
    'tokenizer/bpe_simple_vocab_16e6.txt.gz' = '924691ac288e54409236115652ad4aa250f48203de50a9e4722a6ecd48d6804a'
    'LICENSE' = ''
    'OPENAI-CLIP-MIT.txt' = ''
    'README.md' = ''
    'THIRD_PARTY_NOTICES.md' = ''
}
foreach ($name in $files.Keys) { Get-PinnedFile "$hub/$name" (Join-Path $model $name) $files[$name] }
Write-Host 'Offline payload ready: rclip 5.1.6, OpenCLIP, notices and tokenizer.'
