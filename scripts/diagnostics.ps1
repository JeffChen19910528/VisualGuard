<# .SYNOPSIS  檢查執行環境；服務執行中時一併呼叫內建診斷。 / Check the environment; also runs built-in diagnostics when the service is up. #>
. "$PSScriptRoot\common.ps1"
$problems = 0
function Show([string]$Name, [bool]$Ok, [string]$Detail) {
    $mark = if ($Ok) { 'OK  ' } else { 'FAIL' }
    Write-Host "$mark $Name  $Detail"
    if (-not $Ok) { $script:problems++ }
}
$node = if (Get-Command node -ErrorAction SilentlyContinue) { node -v } else { '' }
Show 'Node.js' ($node -ne '') $node
$runtime = @(dotnet --list-runtimes 2>$null | Select-String '^Microsoft\.AspNetCore\.App 10\.')
Show 'ASP.NET Core 10' ($runtime.Count -gt 0) "$($runtime | Select-Object -Last 1)"
Show (Get-Text '後端' 'Backend') (Test-Path (Join-Path $App 'VisualGuard.Api.exe')) $App
Show (Get-Text '前端' 'Frontend') (Test-Path (Join-Path $App 'wwwroot\index.html')) 'app\wwwroot'
Show 'Worker' (Test-Path (Join-Path $Root 'src\worker\dist\main.js')) 'src\worker\dist'
Show (Get-Text 'Worker 依賴' 'Worker dependencies') (Test-Path (Join-Path $Root 'src\worker\node_modules\playwright')) 'src\worker\node_modules'

$running = Get-VisualGuardProcess
if ($running) {
    $token = (Get-Content (Join-Path $Data 'api-token') -Raw).Trim()
    # Windows PowerShell mis-decodes UTF-8 JSON, so read the bytes explicitly.
    $response = Invoke-WebRequest "http://127.0.0.1:$($running.Port)/api/diagnostics" -Headers @{ 'X-Api-Token' = $token; 'X-VisualGuard-Lang' = (Get-Text 'zh-TW' 'en') } -UseBasicParsing -TimeoutSec 120
    $checks = [Text.Encoding]::UTF8.GetString($response.RawContentStream.ToArray()) | ConvertFrom-Json
    foreach ($check in $checks) { Show $check.name ($check.status -ne 'Error') "[$($check.status)] $($check.detail)" }
} else {
    Write-Host (Get-Text '（服務未執行；啟動後可取得瀏覽器與資料庫診斷）' '(The service is not running; start it for browser and database diagnostics)')
}
if ($problems -gt 0) { exit 1 }
