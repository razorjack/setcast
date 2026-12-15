# Run with -Setup after cloning or updating dependencies. Without it, just activate this shell.
[CmdletBinding()]
param([switch]$Setup)

$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath (Split-Path -Parent $PSScriptRoot)

function Invoke-SetcastTool([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Program $Arguments failed with exit code $LASTEXITCODE. See the output above."
    }
}

function Install-SetcastVitePlus([string]$Version, [string]$Directory) {
    $archive = Join-Path $env:TEMP "setcast-vp-$([guid]::NewGuid()).zip"
    $release = "https://github.com/voidzero-dev/vite-plus/releases/download/v$Version"
    $sha256 = '6ab79ce576b30e5bd1904cc747a87f77346bf98ddb512b3c4ea5d8a43dff836c'
    try {
        Invoke-SetcastTool curl.exe @('-fsSL', "$release/vp-x86_64-pc-windows-msvc.zip", '-o', $archive)
        if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $sha256) {
            throw "Unexpected SHA256 for Vite+ $Version. Verify the release before retrying."
        }
        Expand-Archive -LiteralPath $archive -DestinationPath $Directory -Force
    } finally {
        if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive }
    }
}

if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'This setup needs x64 PowerShell on x64 Windows. See docs/windows.md for manual setup.'
}
foreach ($tool in 'ffmpeg.exe', 'ffprobe.exe') {
    if (-not (Get-Command $tool -ErrorAction SilentlyContinue)) {
        throw "Cannot find $tool on PATH. Run winget install --id Gyan.FFmpeg --exact and reopen your terminal."
    }
}

$version = '0.2.9'
$env:VP_HOME = Join-Path $env:LOCALAPPDATA "Setcast\vp-$version"
$bin = Join-Path $env:VP_HOME 'current\bin'
$vp = Join-Path $bin 'vp.exe'
if (-not (Test-Path -LiteralPath $vp)) {
    if (-not $Setup) { throw 'Run scripts\windows.ps1 -Setup first to install the pinned toolchain.' }
    Install-SetcastVitePlus $version $bin
}

if ($Setup) { Invoke-SetcastTool $vp @('env', 'install') }
$runtime = Invoke-SetcastTool $vp @('env', 'current', '--json') | ConvertFrom-Json
if (-not $runtime.node_path -or -not (Test-Path -LiteralPath $runtime.node_path)) {
    throw 'Missing project Node.js runtime. Rerun scripts\windows.ps1 -Setup.'
}
$nodeBin = Split-Path -Parent $runtime.node_path
$env:Path = "$bin;$nodeBin;$env:Path"
if ((node.exe --version) -ne "v$((Get-Content .node-version -Raw).Trim())") {
    throw 'Wrong Node.js version. Check .node-version and rerun scripts\windows.ps1 -Setup.'
}

if ($Setup) {
    Invoke-SetcastTool $vp @('install', '--frozen-lockfile')
    Invoke-SetcastTool node.exe @('packages/cli/bin/setcast.js', 'browser-install')
    Invoke-SetcastTool $vp @('run', 'demo-assets')
    Invoke-SetcastTool node.exe @('packages/cli/bin/setcast.js', 'doctor')
}
Write-Host "Setcast | Node $($runtime.version) | Vite+ $version | Try vp run ready"
