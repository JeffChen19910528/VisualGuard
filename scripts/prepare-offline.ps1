<#
.SYNOPSIS  從已安裝的目錄產生離線安裝套件（不含你的資料）。 / Make an offline install package (without your data).
.EXAMPLE   .\scripts\prepare-offline.ps1 -Destination D:\vg-offline
#>
param([Parameter(Mandatory)][string]$Destination)
. "$PSScriptRoot\common.ps1"
if (-not (Test-Path (Join-Path $App 'VisualGuard.Api.exe'))) { throw (Get-Text '請先執行 scripts\install.ps1' 'Run scripts\install.ps1 first') }
if ((Test-Path $Destination) -and (Get-ChildItem $Destination -Force)) { throw (Get-Text '目的資料夾必須是空的' 'The destination folder must be empty') }
New-Item -ItemType Directory -Force $Destination | Out-Null

foreach ($item in 'app', 'scripts', 'docs', 'fixtures', 'src\worker\dist', 'src\worker\scripts', 'src\worker\node_modules') {
    $target = Join-Path $Destination $item
    New-Item -ItemType Directory -Force (Split-Path $target) | Out-Null
    Copy-Item (Join-Path $Root $item) $target -Recurse
}
foreach ($file in 'README.md', 'README.zh-TW.md', 'src\worker\package.json') { Copy-Item (Join-Path $Root $file) (Join-Path $Destination $file) }

$cache = if ($env:PLAYWRIGHT_BROWSERS_PATH) { $env:PLAYWRIGHT_BROWSERS_PATH } else { Join-Path $env:LOCALAPPDATA 'ms-playwright' }
Push-Location (Join-Path $Root 'src\worker')
try { $needed = node -e "const p=require('playwright');console.log(JSON.stringify([p.chromium,p.firefox,p.webkit].map(b=>b.executablePath())))" | ConvertFrom-Json }
finally { Pop-Location }
$browsers = Join-Path $Destination 'browsers'
New-Item -ItemType Directory -Force $browsers | Out-Null
$folders = @($needed | Where-Object { Test-Path $_ } | ForEach-Object { ($_.Substring($cache.Length + 1) -split '\\')[0] })
# Chromium's headless build and helper tools sit next to the main browser folders.
$folders += @($folders | Where-Object { $_ -like 'chromium-*' } | ForEach-Object { $_ -replace '^chromium-', 'chromium_headless_shell-' })
$folders += @(Get-ChildItem $cache -Directory | Where-Object { $_.Name -like 'winldd-*' -or $_.Name -like 'ffmpeg-*' } | ForEach-Object Name)
foreach ($name in ($folders | Select-Object -Unique)) {
    if (Test-Path (Join-Path $cache $name)) { Copy-Item (Join-Path $cache $name) (Join-Path $browsers $name) -Recurse; Write-Host (Get-Text "瀏覽器：$name" "Browser: $name") }
}
Set-Content (Join-Path $Destination 'offline-package.txt') "VisualGuard 1.0.0 offline package $(Get-Date -Format s)" -Encoding utf8
Write-Host (Get-Text "離線套件已建立：$Destination" "Offline package created: $Destination")
Write-Host (Get-Text '目標電腦仍需先安裝 Node.js 22 LTS 與 ASP.NET Core 10 Runtime（請一併下載安裝檔）。' 'The target computer still needs Node.js 22 LTS and the ASP.NET Core 10 runtime (download their installers too).')
