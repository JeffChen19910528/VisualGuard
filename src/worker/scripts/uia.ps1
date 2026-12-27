# Reads or drives one Windows application through UI Automation. Output is a single JSON line.
param(
    [Parameter(Mandatory)][ValidateSet('snapshot', 'activate', 'resize')][string]$Action,
    [Parameter(Mandatory)][int]$TargetPid,
    [string]$Out, [string]$Ref, [int]$Width, [int]$Height
)
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Drawing
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Vg {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int height, bool repaint);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
}
'@
[Vg]::SetProcessDPIAware() | Out-Null
$AE = [System.Windows.Automation.AutomationElement]

# The front-most top-level window of the process, so that a dialog opened by a step is the one inspected.
$byPid = New-Object System.Windows.Automation.PropertyCondition($AE::ProcessIdProperty, $TargetPid)
$window = $null
foreach ($i in 1..100) {
    # A process can own helper windows without a size; take the first real one.
    $window = $AE::RootElement.FindAll([System.Windows.Automation.TreeScope]::Children, $byPid) |
        Where-Object { -not $_.Current.BoundingRectangle.IsEmpty -and $_.Current.BoundingRectangle.Width -gt 1 } | Select-Object -First 1
    if ($window) { break }
    if (-not (Get-Process -Id $TargetPid -ErrorAction SilentlyContinue)) { throw 'process exited' }
    Start-Sleep -Milliseconds 100
}
if (-not $window) { throw 'no window' }
$handle = [IntPtr]$window.Current.NativeWindowHandle
$rect = New-Object Vg+RECT

if ($Action -eq 'resize') {
    # A process started hidden has its first ShowWindow call replaced with "hide", so the call is made twice.
    [Vg]::ShowWindow($handle, 1) | Out-Null
    [Vg]::ShowWindow($handle, 1) | Out-Null
    [Vg]::MoveWindow($handle, 40, 40, $Width, $Height, $true) | Out-Null
    Start-Sleep -Milliseconds 300
    '{"ok":true}'; exit 0
}

$walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker

if ($Action -eq 'activate') {
    # Ref is the child index path produced by the snapshot.
    $element = $window
    foreach ($index in ($Ref -split '\.' | Where-Object { $_ -ne '' })) {
        $element = $walker.GetFirstChild($element)
        for ($i = 0; $i -lt [int]$index; $i++) { $element = $walker.GetNextSibling($element) }
    }
    $pattern = $null
    $native = [IntPtr]$element.Current.NativeWindowHandle
    # Classic Win32 and WinForms buttons: posting the click does not block when it opens a modal dialog.
    if ($native -ne [IntPtr]::Zero -and $element.Current.ClassName -match 'BUTTON') { [Vg]::PostMessage($native, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
    elseif ($element.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$pattern)) { $pattern.Invoke() }
    elseif ($element.TryGetCurrentPattern([System.Windows.Automation.SelectionItemPattern]::Pattern, [ref]$pattern)) { $pattern.Select() }
    elseif ($element.TryGetCurrentPattern([System.Windows.Automation.ExpandCollapsePattern]::Pattern, [ref]$pattern)) { $pattern.Expand() }
    elseif ($element.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$pattern)) { $pattern.Toggle() }
    else { throw 'element cannot be activated' }
    Start-Sleep -Milliseconds 400
    '{"ok":true}'; exit 0
}

[Vg]::GetWindowRect($handle, [ref]$rect) | Out-Null
$w = $rect.Right - $rect.Left; $h = $rect.Bottom - $rect.Top
$bitmap = New-Object System.Drawing.Bitmap($w, $h)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$dc = $graphics.GetHdc()
[Vg]::PrintWindow($handle, $dc, 2) | Out-Null
$graphics.ReleaseHdc($dc); $graphics.Dispose()
$bitmap.Save($Out, [System.Drawing.Imaging.ImageFormat]::Png); $bitmap.Dispose()

$script:count = 0
function Read-Node($element, [string]$path, [int]$depth) {
    $c = $element.Current
    $r = $c.BoundingRectangle
    $children = New-Object System.Collections.ArrayList
    $type = $c.ControlType.ProgrammaticName -replace '^ControlType\.', ''
    # The system title bar and scroll bar parts belong to Windows, not to the application under test.
    if ($depth -lt 25 -and $type -notin 'TitleBar', 'ScrollBar') {
        $child = $walker.GetFirstChild($element); $i = 0
        while ($child -and $script:count -lt 1500) {
            $script:count++
            [void]$children.Add((Read-Node $child "$path.$i" ($depth + 1)))
            $child = $walker.GetNextSibling($child); $i++
        }
    }
    $scroll = $null
    $scrollable = $element.TryGetCurrentPattern([System.Windows.Automation.ScrollPattern]::Pattern, [ref]$scroll)
    $box = if ($r.IsEmpty) { @{ x = 0; y = 0; width = 0; height = 0 } } else { @{ x = [int]($r.X - $rect.Left); y = [int]($r.Y - $rect.Top); width = [int]$r.Width; height = [int]$r.Height } }
    # WinForms assigns window handles as automation ids; those change every start and are dropped.
    $id = if ($c.AutomationId -match '^\d+$') { '' } else { $c.AutomationId }
    @{ role = $type; id = $id; name = $c.Name; rect = $box; scrollable = $scrollable; offscreen = $c.IsOffscreen; ref = $path; children = $children }
}
@{ width = $w; height = $h; root = (Read-Node $window '' 0) } | ConvertTo-Json -Depth 64 -Compress
