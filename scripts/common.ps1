# Shared by the other scripts.
$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
$App = Join-Path $Root 'app'
$Data = if ($env:VISUALGUARD_DATA) { $env:VISUALGUARD_DATA } else { Join-Path $Root 'data' }
$PidFile = Join-Path $Data 'visualguard.pid'
if (Test-Path (Join-Path $Root 'browsers')) { $env:PLAYWRIGHT_BROWSERS_PATH = Join-Path $Root 'browsers' }

# Messages are English or Traditional Chinese: VISUALGUARD_LANG (en, zh-TW), else the system's display language.
$Chinese = if ($env:VISUALGUARD_LANG) { $env:VISUALGUARD_LANG -like 'zh*' } else { (Get-UICulture).Name -like 'zh*' }
function Get-Text([string]$Zh, [string]$En) { if ($Chinese) { $Zh } else { $En } }

# Returns the running VisualGuard process only if it really is the one from this folder.
function Get-VisualGuardProcess {
    if (-not (Test-Path $PidFile)) { return $null }
    $saved = (Get-Content $PidFile -Raw).Trim() -split ' '
    $process = Get-Process -Id ([int]$saved[0]) -ErrorAction SilentlyContinue
    if ($process -and $process.Path -eq (Join-Path $App 'VisualGuard.Api.exe')) {
        return [pscustomobject]@{ Process = $process; Port = [int]$saved[1] }
    }
    return $null
}

function Assert-LastExit([string]$Step) { if ($LASTEXITCODE -ne 0) { throw (Get-Text "$Step 失敗（exit $LASTEXITCODE）" "$Step failed (exit $LASTEXITCODE)") } }
