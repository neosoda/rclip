# Windows x64 only. Downloads occur at build time, never on the user's first search.
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version Latest
if ($env:OS -ne 'Windows_NT' -or -not [Environment]::Is64BitOperatingSystem -or $env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'RclipGUI currently supports Windows x64 builds only.'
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
    # Use the normal upstream development build (prebuilt ONNX Runtime).
    # Its Windows C/C++ runtime is dynamic; do not force a mismatched static CRT.
    $savedFlags = $env:RUSTFLAGS
    $savedOrt = $env:ORT_LIB_LOCATION
    try {
        Remove-Item Env:RUSTFLAGS -ErrorAction SilentlyContinue
        Remove-Item Env:ORT_LIB_LOCATION -ErrorAction SilentlyContinue
        cargo build --locked --release --bin rclip --target x86_64-pc-windows-msvc --target-dir $target
        if ($LASTEXITCODE -ne 0) { throw 'Native rclip compilation failed.' }
    } finally { $env:RUSTFLAGS = $savedFlags; $env:ORT_LIB_LOCATION = $savedOrt }
    $built = Join-Path $target 'x86_64-pc-windows-msvc\release\rclip.exe'
    Copy-Item -LiteralPath $built -Destination (Join-Path $engine 'rclip.exe') -Force
    # App-local deployment of the toolset's redistributable runtime, not DLLs from System32.
    # This avoids requiring a separate VC++ installation on end-user computers.
    $vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
    if (-not (Test-Path -LiteralPath $vswhere)) { throw 'Visual Studio Build Tools / vswhere not found.' }
    $vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if (-not $vs) { throw 'Visual C++ x64 Build Tools not found.' }
    $redistRoot = Join-Path $vs 'VC\Redist\MSVC'
    $crt = @(Get-ChildItem -LiteralPath $redistRoot -Directory | Where-Object { $_.Name -match '^\d+(\.\d+)+$' } | Sort-Object { [version]$_.Name } -Descending | ForEach-Object {
        Get-ChildItem -Path (Join-Path $_.FullName 'x64\Microsoft.VC*.CRT') -Directory -ErrorAction SilentlyContinue
    } | Where-Object { Test-Path -LiteralPath (Join-Path $_.FullName 'vcruntime140.dll') } | Select-Object -First 1)
    if ($crt.Count -ne 1) { throw 'The redistributable x64 MSVC CRT folder was not found. Add the VC++ Redistributable component to Visual Studio Build Tools.' }
    Get-ChildItem -LiteralPath $crt[0].FullName -File -Filter '*.dll' | Copy-Item -Destination $engine -Force
    # If the chosen ONNX build provides app-local DLLs, retain them next to the executable.
    $nativeDlls = @(Get-ChildItem -LiteralPath (Split-Path -Parent $built) -File -Filter 'onnxruntime*.dll')
    foreach ($dll in $nativeDlls) { Copy-Item -LiteralPath $dll.FullName -Destination $engine -Force }
    $builtVersion = & (Join-Path $engine 'rclip.exe') --version
    if ($LASTEXITCODE -ne 0 -or "$builtVersion" -notmatch '5\.1\.6') { throw 'The rebuilt rclip executable did not start.' }
    # The upstream SBOM is for the original binary, not this locally compiled fork.
    Move-Item -LiteralPath (Join-Path $engine 'rclip.cdx.json') -Destination (Join-Path $engine 'upstream-5.1.6.cdx.json') -Force
    Set-Content -LiteralPath (Join-Path $engine 'NEOCLIP-BUILD.txt') -Encoding UTF8 -Value @(
        'rclip 5.1.6 built from the RclipGUI fork with opt-in structured progress.',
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

# Translation runtime and quantized OPUS-MT model are served only from local frontend assets.
$desktop = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$translation = Join-Path $desktop 'public\translator'
$runtime = Join-Path $translation 'runtime'
$transformers = Join-Path $desktop 'node_modules\@huggingface\transformers'
if (-not (Test-Path -LiteralPath (Join-Path $transformers 'package.json'))) { throw 'Run npm install before building RclipGUI.' }
$transformersVersion = (Get-Content -LiteralPath (Join-Path $transformers 'package.json') -Raw | ConvertFrom-Json).version
if ($transformersVersion -ne '3.8.1') { throw "Unexpected Transformers.js version: $transformersVersion" }
New-Item -ItemType Directory -Force -Path $runtime | Out-Null
foreach ($file in @('transformers.web.min.js','ort-wasm-simd-threaded.jsep.mjs','ort-wasm-simd-threaded.jsep.wasm')) {
    Copy-Item -LiteralPath (Join-Path $transformers "dist\$file") -Destination $runtime -Force
}
Copy-Item -LiteralPath (Join-Path $transformers 'LICENSE') -Destination (Join-Path $runtime 'TRANSFORMERS-LICENSE.txt') -Force
$ortPackage = Join-Path $desktop 'node_modules\onnxruntime-web'
if (-not (Test-Path -LiteralPath $ortPackage)) { $ortPackage = Join-Path $transformers 'node_modules\onnxruntime-web' }
if (Test-Path -LiteralPath $ortPackage) {
    Get-ChildItem -LiteralPath $ortPackage -File | Where-Object { $_.Name -match '^(LICENSE|ThirdPartyNotices|NOTICE)' } | ForEach-Object {
        Copy-Item -LiteralPath $_.FullName -Destination (Join-Path $runtime "ONNXRUNTIME-$($_.Name)") -Force
    }
}
$translationRevision = '6b166a182780e118c997879d0ad5be4b53671644'
$translationHub = "https://huggingface.co/Xenova/opus-mt-fr-en/resolve/$translationRevision"
$translationModel = Join-Path $translation 'models\Xenova\opus-mt-fr-en'
$translationFiles = [ordered]@{
    'config.json' = ''
    'generation_config.json' = ''
    'tokenizer.json' = ''
    'tokenizer_config.json' = ''
    'special_tokens_map.json' = ''
    'README.md' = ''
    'onnx/encoder_model_quantized.onnx' = 'e727cb26ac6bf816394c49671af69c9ae5798868fed1e40849872415dffc1772'
    'onnx/decoder_model_merged_quantized.onnx' = '73bc7ac8e29c42e6f212ebcc29a2991d3646a04aabb642c0036aa54b40e4e1a9'
}
foreach ($name in $translationFiles.Keys) { Get-PinnedFile "$translationHub/$name" (Join-Path $translationModel $name) $translationFiles[$name] }
Get-PinnedFile 'https://www.apache.org/licenses/LICENSE-2.0.txt' (Join-Path $translationModel 'LICENSE.txt')
Set-Content -LiteralPath (Join-Path $translationModel 'NEOCLIP-NOTICE.txt') -Encoding UTF8 -Value @(
    'OPUS-MT French to English: Helsinki-NLP/opus-mt-fr-en (Apache-2.0).',
    'ONNX conversion and quantization: Xenova/opus-mt-fr-en.',
    "Pinned revision: $translationRevision",
    'https://huggingface.co/Helsinki-NLP/opus-mt-fr-en',
    'https://huggingface.co/Xenova/opus-mt-fr-en'
)
Write-Host 'Offline French-English translator ready.'
