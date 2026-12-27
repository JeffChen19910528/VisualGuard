<#
.SYNOPSIS  安裝 VisualGuard（這是唯一需要網路的步驟）。 / Install VisualGuard (the only step that needs the network).
.PARAMETER Browsers  要安裝的 Playwright 瀏覽器。
.PARAMETER SkipBrowsers  不下載瀏覽器。
#>
param([string[]]$Browsers = @('chromium', 'firefox', 'webkit'), [switch]$SkipBrowsers)
. "$PSScriptRoot\common.ps1"

if (Get-VisualGuardProcess) { throw (Get-Text 'VisualGuard 正在執行，請先執行 scripts\stop.ps1' 'VisualGuard is running; run scripts\stop.ps1 first') }

# An offline package already contains the built app; only verify the runtimes.
$packaged = (Test-Path (Join-Path $Root 'offline-package.txt'))

if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw (Get-Text '找不到 Node.js，請安裝 Node.js 22 LTS 以上版本' 'Node.js not found; install Node.js 22 LTS or newer') }
$node = [version]((node -v).TrimStart('v'))
if ($node -lt [version]'22.12.0') { throw (Get-Text "Node.js 版本過舊（$node），需要 22.12 以上" "Node.js $node is too old; 22.12 or newer is required") }
if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) { throw (Get-Text '找不到 .NET，請安裝 .NET 10 SDK' '.NET not found; install the .NET 10 SDK') }
if (-not (dotnet --list-runtimes | Select-String '^Microsoft\.AspNetCore\.App 10\.')) { throw (Get-Text '缺少 ASP.NET Core 10 Runtime' 'The ASP.NET Core 10 runtime is missing') }
Write-Host (Get-Text "Node.js $node、ASP.NET Core 10 已就緒" "Node.js $node and ASP.NET Core 10 are ready")

if ($packaged) { Write-Host (Get-Text '離線套件：無需建置或下載。請執行 scripts\start.ps1' 'Offline package: nothing to build or download. Run scripts\start.ps1'); return }

$sdk = dotnet --list-sdks | ForEach-Object { [int]($_ -split '\.')[0] } | Sort-Object -Descending | Select-Object -First 1
if ($sdk -lt 10) { throw (Get-Text '從原始碼建置需要 .NET 10 SDK 以上' 'Building from source needs the .NET 10 SDK or newer') }

Write-Host (Get-Text '[1/4] 建置瀏覽器 worker' '[1/4] Building the browser worker')
Push-Location (Join-Path $Root 'src\worker')
try {
    npm ci --no-audit --no-fund; Assert-LastExit 'worker npm ci'
    npm run build; Assert-LastExit 'worker build'
    if (-not $SkipBrowsers) {
        Write-Host (Get-Text '[2/4] 安裝 Playwright 瀏覽器' '[2/4] Installing Playwright browsers')
        npx --no-install playwright install @Browsers; Assert-LastExit 'playwright install'
    } else { Write-Host (Get-Text '[2/4] 略過瀏覽器下載' '[2/4] Skipping browser download') }
} finally { Pop-Location }

Write-Host (Get-Text '[3/4] 建置前端' '[3/4] Building the frontend')
Push-Location (Join-Path $Root 'src\frontend')
try {
    npm ci --no-audit --no-fund; Assert-LastExit 'frontend npm ci'
    npm run build; Assert-LastExit 'frontend build'
} finally { Pop-Location }

Write-Host (Get-Text '[4/4] 發行後端' '[4/4] Publishing the backend')
dotnet publish (Join-Path $Root 'src\backend\VisualGuard.Api') -c Release -o $App --nologo; Assert-LastExit 'dotnet publish'
Write-Host (Get-Text "`n安裝完成。執行 scripts\start.ps1 啟動。" "`nInstalled. Run scripts\start.ps1 to start.")
