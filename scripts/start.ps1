<# .SYNOPSIS  啟動 VisualGuard（只綁定 127.0.0.1）。 / Start VisualGuard (binds 127.0.0.1 only). #>
param([int]$Port = 5290, [switch]$NoBrowser)
. "$PSScriptRoot\common.ps1"

$exe = Join-Path $App 'VisualGuard.Api.exe'
if (-not (Test-Path $exe)) { throw (Get-Text '尚未安裝，請先執行 scripts\install.ps1' 'Not installed; run scripts\install.ps1 first') }

$running = Get-VisualGuardProcess
if ($running) {
    $Port = $running.Port
    Write-Host (Get-Text "VisualGuard 已在執行（PID $($running.Process.Id)）" "VisualGuard is already running (PID $($running.Process.Id))")
} else {
    if (Get-NetTCPConnection -State Listen -LocalPort $Port -ErrorAction SilentlyContinue) { throw (Get-Text "連接埠 $Port 已被占用，請用 -Port 指定其他值" "Port $Port is in use; choose another with -Port") }
    $logs = Join-Path $Data 'logs'
    New-Item -ItemType Directory -Force $logs | Out-Null
    $env:VISUALGUARD_DATA = $Data
    $env:VisualGuard__Port = "$Port"
    $env:DOTNET_CLI_TELEMETRY_OPTOUT = '1'
    $process = Start-Process -FilePath $exe -WorkingDirectory $App -WindowStyle Hidden -PassThru `
        -RedirectStandardOutput (Join-Path $logs 'visualguard.log') -RedirectStandardError (Join-Path $logs 'visualguard.err.log')
    Set-Content -Path $PidFile -Value "$($process.Id) $Port" -Encoding ascii
    $ready = $false
    foreach ($i in 1..60) {
        if ($process.HasExited) { break }
        try { Invoke-RestMethod "http://127.0.0.1:$Port/api/health" -TimeoutSec 2 | Out-Null; $ready = $true; break } catch { Start-Sleep -Milliseconds 500 }
    }
    if (-not $ready) { throw (Get-Text "啟動失敗，請查看 $logs" "Start failed; see $logs") }
    Write-Host (Get-Text "VisualGuard 已啟動（PID $($process.Id)）" "VisualGuard started (PID $($process.Id))")
}

$token = (Get-Content (Join-Path $Data 'api-token') -Raw).Trim()
if ($NoBrowser) {
    Write-Host (Get-Text "網址：http://127.0.0.1:$Port/ （首次進入需附上 ?token=，內容在 $Data\api-token）" "Address: http://127.0.0.1:$Port/ (add ?token= the first time; the value is in $Data\api-token)")
} else {
    Start-Process "http://127.0.0.1:$Port/?token=$token"
    Write-Host (Get-Text "已在瀏覽器開啟 http://127.0.0.1:$Port/" "Opened http://127.0.0.1:$Port/ in the browser")
}
