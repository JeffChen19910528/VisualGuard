# Samples TCP connections of a process tree and records every non-loopback peer.
param([int]$RootPid, [string]$Out)
$seen = @{}
$samples = 0
$most = 0
$names = @{}
while (Get-Process -Id $RootPid -ErrorAction SilentlyContinue) {
    $all = Get-CimInstance Win32_Process -Property ProcessId, ParentProcessId, Name, CreationDate
    $born = @{}; foreach ($p in $all) { $born[[int]$p.ProcessId] = $p.CreationDate }
    $ids = [System.Collections.Generic.HashSet[int]]::new()
    [void]$ids.Add($RootPid)
    # Parent PIDs get reused: a process older than its supposed parent is not a child.
    do { $added = $false; foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId) -and $p.CreationDate -ge $born[[int]$p.ParentProcessId] -and $ids.Add([int]$p.ProcessId)) { $added = $true } } } while ($added)
    if ($ids.Count -gt $most) { $most = $ids.Count }
    foreach ($p in $all) { if ($ids.Contains([int]$p.ProcessId)) { $names[$p.Name] = $true } }
    foreach ($c in (Get-NetTCPConnection -ErrorAction SilentlyContinue)) {
        if ($ids.Contains([int]$c.OwningProcess) -and $c.State -ne 'Listen' -and $c.RemoteAddress -notmatch '^(127\.|::1$|0\.0\.0\.0$|::$)') {
            $name = ($all | Where-Object ProcessId -eq $c.OwningProcess).Name
            $seen["$name $($c.RemoteAddress):$($c.RemotePort)"] = $true
        }
    }
    $samples++
    @{ samples = $samples; maxProcesses = $most; processes = @($names.Keys); external = @($seen.Keys) } | ConvertTo-Json | Set-Content $Out -Encoding utf8
    Start-Sleep -Milliseconds 300
}
