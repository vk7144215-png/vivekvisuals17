$ErrorActionPreference = "Stop"

$Root = $PSScriptRoot
$Out = Join-Path $Root "www"

if (Test-Path $Out) {
    Remove-Item -Path $Out -Recurse -Force
}
New-Item -ItemType Directory -Path $Out -Force | Out-Null

# Bundle core UI + images + 60 frames into www/ (~6 MB) for <80ms instant startup without white flash.
# Large .mp4 files stream from GitHub Releases / Netlify so the app remains lightweight and fast.
$RootFiles = @(
    "index.html",
    "style.css",
    "script.js",
    "videos.js",
    "offline.html"
)

foreach ($f in $RootFiles) {
    $src = Join-Path $Root $f
    if (Test-Path $src) {
        Copy-Item -Path $src -Destination (Join-Path $Out $f) -Force
    }
}

$AssetsSrc = Join-Path $Root "assets"
$AssetsDst = Join-Path $Out "assets"
New-Item -ItemType Directory -Path $AssetsDst -Force | Out-Null

Get-ChildItem -Path $AssetsSrc -Recurse -File | Where-Object {
    $_.Extension -notmatch '^\.(mp4|mov|webm|mkv)$'
} | ForEach-Object {
    $rel = $_.FullName.Substring($AssetsSrc.Length).TrimStart('\')
    $destFile = Join-Path $AssetsDst $rel
    $destDir = Split-Path -Path $destFile -Parent
    if (-not (Test-Path $destDir)) {
        New-Item -ItemType Directory -Path $destDir -Force | Out-Null
    }
    Copy-Item -Path $_.FullName -Destination $destFile -Force
}

$totalMb = [math]::Round(((Get-ChildItem -Path $Out -Recurse -File | Measure-Object -Property Length -Sum).Sum / 1MB), 2)
Write-Output "Built fast instant-boot www/ bundle successfully: $totalMb MB"
