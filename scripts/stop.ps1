<# .SYNOPSIS  停止 VisualGuard 及它啟動的瀏覽器。 / Stop VisualGuard and the browsers it started. #>
. "$PSScriptRoot\common.ps1"
$running = Get-VisualGuardProcess
if (-not $running) { Write-Host (Get-Text 'VisualGuard 沒有在執行' 'VisualGuard is not running'); Remove-Item $PidFile -ErrorAction SilentlyContinue; return }
taskkill /PID $running.Process.Id /T /F | Out-Null
Remove-Item $PidFile -ErrorAction SilentlyContinue
Write-Host (Get-Text 'VisualGuard 已停止' 'VisualGuard stopped')
