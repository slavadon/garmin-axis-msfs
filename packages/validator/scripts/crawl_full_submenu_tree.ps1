<#
.SYNOPSIS
  Exhaustive Garmin AXIS Trainer Submenu Tree Crawler.
  Explores EVERY top-bar control, PFD touch zone, PFW Menu & Settings,
  Bottom Status Bar / Messages tabs, Direct-To tabs, Apps -> Primary (all 7 apps,
  all tabs, all Menus & scrolled sub-rows), Apps -> Quick Actions (all 7),
  and Apps -> Settings & Tools (all 11) with automatic scroll-page discovery,
  perceptual-hash transition verification, and self-healing BACK unwinding.

  Outputs:
    packages\validator\captures\trainer_tree\*.png
    packages\validator\captures\trainer_tree\submenu_tree.json
    packages\validator\captures\trainer_tree\submenu_tree.md
#>
param(
  [int]$ClickDelayMs = 480,
  [switch]$SkipScreenClean
)

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type -ReferencedAssemblies @("System.Drawing", "System.Windows.Forms") -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;
using System.Text;

public class AxisTreeCrawlerWin32 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll")] public static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);
    [DllImport("user32.dll")] public static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr hWnd);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int X, int Y);
    [DllImport("user32.dll")] public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();

    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X, Y; }

    public class WinInfo {
        public long Handle;
        public string ProcessName;
        public string Title;
        public int ClientLeft, ClientTop, ClientWidth, ClientHeight;
    }

    public static WinInfo FindTrainer() {
        SetProcessDPIAware();
        WinInfo best = null;
        long bestArea = 0;
        EnumWindows((hWnd, lParam) => {
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            string procName = "";
            try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { return true; }
            if (!procName.Equals("axis_simulator", StringComparison.OrdinalIgnoreCase)) return true;
            if (!IsWindowVisible(hWnd) && !IsIconic(hWnd)) return true;
            if (IsIconic(hWnd)) { ShowWindow(hWnd, 9); System.Threading.Thread.Sleep(250); }
            RECT cr; GetClientRect(hWnd, out cr);
            int cw = cr.Right - cr.Left;
            int ch = cr.Bottom - cr.Top;
            if (cw < 300 || ch < 200) return true;
            POINT pt = new POINT { X = 0, Y = 0 };
            ClientToScreen(hWnd, ref pt);
            var sb = new StringBuilder(256);
            GetWindowText(hWnd, sb, 256);
            long area = (long)cw * ch;
            if (area > bestArea) {
                bestArea = area;
                best = new WinInfo {
                    Handle = hWnd.ToInt64(),
                    ProcessName = procName,
                    Title = sb.ToString(),
                    ClientLeft = pt.X, ClientTop = pt.Y, ClientWidth = cw, ClientHeight = ch
                };
            }
            return true;
        }, IntPtr.Zero);
        return best;
    }

    public static byte[] ComputeRegionSignature(Bitmap bmp, double x0, double y0, double x1, double y1, int gw, int gh) {
        int sx0 = Math.Max(0, (int)(bmp.Width * x0));
        int sy0 = Math.Max(0, (int)(bmp.Height * y0));
        int sw = Math.Max(1, (int)(bmp.Width * (x1 - x0)));
        int sh = Math.Max(1, (int)(bmp.Height * (y1 - y0)));
        byte[] sig = new byte[gw * gh];
        for (int gy = 0; gy < gh; gy++) {
            int py = Math.Min(bmp.Height - 1, sy0 + (gy * sh) / gh + sh / (2 * gh));
            for (int gx = 0; gx < gw; gx++) {
                int px = Math.Min(bmp.Width - 1, sx0 + (gx * sw) / gw + sw / (2 * gw));
                Color c = bmp.GetPixel(px, py);
                sig[gy * gw + gx] = (byte)((c.R * 30 + c.G * 59 + c.B * 11) / 100);
            }
        }
        return sig;
    }

    public static double SignatureDiff(byte[] a, byte[] b) {
        if (a == null || b == null || a.Length != b.Length) return 100.0;
        int changed = 0;
        for (int i = 0; i < a.Length; i++) {
            if (Math.Abs(a[i] - b[i]) > 14) changed++;
        }
        return (100.0 * changed) / a.Length;
    }

    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
}
"@

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$outDir = Join-Path (Split-Path -Parent $scriptDir) "captures\trainer_tree"
if (Test-Path $outDir) { Remove-Item -Recurse -Force $outDir }
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

$win = [AxisTreeCrawlerWin32]::FindTrainer()
if (-not $win) {
  throw "Could not find axis_simulator window! Make sure Garmin AXIS Trainer is open on your desktop."
}

$hwnd = [IntPtr]$win.Handle
Write-Host ("Found Trainer: {0} ({1}x{2} at {3},{4})" -f $win.ProcessName, $win.ClientWidth, $win.ClientHeight, $win.ClientLeft, $win.ClientTop)
Write-Host "Starting EXHAUSTIVE submenu tree crawl (~90-120s). Please keep hands off the mouse until finished!"
[AxisTreeCrawlerWin32]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 350

$script:nodes = New-Object System.Collections.ArrayList
$script:edges = New-Object System.Collections.ArrayList
$script:seq = 0
$script:rootSig = $null

function Capture-Frame {
  [AxisTreeCrawlerWin32]::SetForegroundWindow($hwnd) | Out-Null
  Start-Sleep -Milliseconds 90
  $bmp = New-Object System.Drawing.Bitmap($win.ClientWidth, $win.ClientHeight)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($win.ClientLeft, $win.ClientTop, 0, 0, (New-Object System.Drawing.Size($win.ClientWidth, $win.ClientHeight)))
  $g.Dispose()
  return $bmp
}

function Get-MfwSig([System.Drawing.Bitmap]$bmp) {
  # Hash right MFW + modal region (excludes live ticking clock/attitude on PFD)
  return [AxisTreeCrawlerWin32]::ComputeRegionSignature($bmp, 0.55, 0.19, 0.96, 0.78, 36, 28)
}

function Get-FullSig([System.Drawing.Bitmap]$bmp) {
  return [AxisTreeCrawlerWin32]::ComputeRegionSignature($bmp, 0.05, 0.13, 0.96, 0.82, 40, 28)
}

function Click-Norm([double]$nx, [double]$ny, [int]$delayMs = -1) {
  if ($delayMs -lt 0) { $delayMs = $ClickDelayMs }
  [AxisTreeCrawlerWin32]::SetForegroundWindow($hwnd) | Out-Null
  $ax = [int]($win.ClientLeft + $win.ClientWidth * $nx)
  $ay = [int]($win.ClientTop + $win.ClientHeight * $ny)
  [AxisTreeCrawlerWin32]::SetCursorPos($ax, $ay) | Out-Null
  Start-Sleep -Milliseconds 25
  [AxisTreeCrawlerWin32]::mouse_event([AxisTreeCrawlerWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 55
  [AxisTreeCrawlerWin32]::mouse_event([AxisTreeCrawlerWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds $delayMs
}

function Drag-Norm([double]$x0, [double]$y0, [double]$x1, [double]$y1, [int]$steps = 10) {
  [AxisTreeCrawlerWin32]::SetForegroundWindow($hwnd) | Out-Null
  $ax0 = [int]($win.ClientLeft + $win.ClientWidth * $x0)
  $ay0 = [int]($win.ClientTop + $win.ClientHeight * $y0)
  $ax1 = [int]($win.ClientLeft + $win.ClientWidth * $x1)
  $ay1 = [int]($win.ClientTop + $win.ClientHeight * $y1)
  [AxisTreeCrawlerWin32]::SetCursorPos($ax0, $ay0) | Out-Null
  Start-Sleep -Milliseconds 30
  [AxisTreeCrawlerWin32]::mouse_event([AxisTreeCrawlerWin32]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
  for ($i = 1; $i -le $steps; $i++) {
    $ix = [int]($ax0 + ($ax1 - $ax0) * ($i / [double]$steps))
    $iy = [int]($ay0 + ($ay1 - $ay0) * ($i / [double]$steps))
    [AxisTreeCrawlerWin32]::SetCursorPos($ix, $iy) | Out-Null
    Start-Sleep -Milliseconds 18
  }
  [AxisTreeCrawlerWin32]::mouse_event([AxisTreeCrawlerWin32]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds 420
}

function Press-RightBack { Click-Norm 0.810 0.906 380 }
function Press-RightMenu { Click-Norm 0.732 0.906 460 }
function Press-LeftBack  { Click-Norm 0.190 0.906 380 }
function Press-LeftMenu  { Click-Norm 0.270 0.906 460 }
function Press-DirectTo  { Click-Norm 0.652 0.906 460 }

function Save-Node([string]$nodeId, [string]$parentId, [string]$label, [string]$trigger, [double]$nx, [double]$ny, [double]$diffPct, [System.Drawing.Bitmap]$bmp) {
  $script:seq++
  $safeId = ($nodeId -replace '[^a-zA-Z0-9_\-]', '_')
  $fname = ("{0:D3}_{1}.png" -f $script:seq, $safeId)
  $fpath = Join-Path $outDir $fname
  $bmp.Save($fpath, [System.Drawing.Imaging.ImageFormat]::Png)
  $nodeObj = [PSCustomObject]@{
    seq = $script:seq
    id = $nodeId
    parentId = $parentId
    label = $label
    file = $fname
    diffPct = [Math]::Round($diffPct, 2)
  }
  [void]$script:nodes.Add($nodeObj)
  if ($parentId) {
    $edgeObj = [PSCustomObject]@{
      from = $parentId
      to = $nodeId
      label = $label
      trigger = $trigger
      normX = $nx
      normY = $ny
      diffPct = [Math]::Round($diffPct, 2)
      kind = if ($diffPct -ge 4.0) { "SCREEN" } elseif ($diffPct -ge 0.4) { "TOGGLE_OR_UPDATE" } else { "NOOP" }
    }
    [void]$script:edges.Add($edgeObj)
  }
  Write-Host ("[{0:D3}] {1}  (diff={2:F1}%) -> {3}" -f $script:seq, $nodeId, $diffPct, $fname)
}

function Unwind-AllModals {
  for ($i = 0; $i -lt 5; $i++) {
    $b1 = Capture-Frame; $s1 = Get-MfwSig $b1; $b1.Dispose()
    Press-RightBack
    $b2 = Capture-Frame; $s2 = Get-MfwSig $b2; $b2.Dispose()
    if ([AxisTreeCrawlerWin32]::SignatureDiff($s1, $s2) -lt 1.0) { break }
  }
  Press-LeftBack
}

function Open-AppsTab([string]$tab) {
  Unwind-AllModals
  Click-Norm 0.935 0.773 450 # 3x3 Apps button
  if ($tab -eq 'PRIMARY')  { Click-Norm 0.916 0.326 380 }
  elseif ($tab -eq 'QUICK')    { Click-Norm 0.916 0.396 380 }
  elseif ($tab -eq 'SETTINGS') { Click-Norm 0.916 0.464 380 }
}

function Scroll-CapturePages([string]$baseId, [string]$parentId, [string]$label, [double]$dragX = 0.75, [int]$maxPages = 3) {
  $prevBmp = Capture-Frame
  $prevSig = Get-MfwSig $prevBmp
  $prevBmp.Dispose()
  for ($p = 2; $p -le $maxPages; $p++) {
    Drag-Norm $dragX 0.68 $dragX 0.34 10
    $curBmp = Capture-Frame
    $curSig = Get-MfwSig $curBmp
    $diff = [AxisTreeCrawlerWin32]::SignatureDiff($prevSig, $curSig)
    if ($diff -lt 1.5) {
      $curBmp.Dispose()
      break
    }
    Save-Node "${baseId}__scroll_p${p}" $baseId "${label} (Scrolled p${p})" "drag_up" $dragX 0.68 $diff $curBmp
    $prevSig = $curSig
    $curBmp.Dispose()
  }
  # Scroll back to top
  for ($p = 2; $p -le $maxPages; $p++) {
    Drag-Norm $dragX 0.34 $dragX 0.68 8
  }
}

function Probe-ChildClick([string]$parentId, [string]$childId, [string]$label, [double]$nx, [double]$ny, [bool]$returnViaBack = $true, [bool]$captureScroll = $false, [bool]$useFullSig = $false) {
  $beforeBmp = Capture-Frame
  $beforeSig = if ($useFullSig) { Get-FullSig $beforeBmp } else { Get-MfwSig $beforeBmp }
  $beforeBmp.Dispose()

  Click-Norm $nx $ny
  $afterBmp = Capture-Frame
  $afterSig = if ($useFullSig) { Get-FullSig $afterBmp } else { Get-MfwSig $afterBmp }
  $diff = [AxisTreeCrawlerWin32]::SignatureDiff($beforeSig, $afterSig)

  Save-Node $childId $parentId $label "click" $nx $ny $diff $afterBmp
  $afterBmp.Dispose()

  if ($captureScroll -and $diff -ge 3.0) {
    Scroll-CapturePages $childId $parentId $label
  }

  if ($returnViaBack -and $diff -ge 2.5) {
    Press-RightBack
    $checkBmp = Capture-Frame
    $checkSig = if ($useFullSig) { Get-FullSig $checkBmp } else { Get-MfwSig $checkBmp }
    $checkBmp.Dispose()
    if ([AxisTreeCrawlerWin32]::SignatureDiff($beforeSig, $checkSig) -gt 4.0) {
      # Try modal top-left back arrow fallback or second RightBack
      Press-RightBack
    }
  }
  return $diff
}

function Probe-MenuRows([string]$menuId, [array]$rows) {
  foreach ($r in $rows) {
    $cid = "${menuId}__$($r.id)"
    $d = Probe-ChildClick $menuId $cid $r.label $r.x $r.y $true ($r.scroll -eq $true) $false
    # If it toggled a switch in place (small diff), click again to restore state cleanly
    if ($r.restoreToggle -and $d -ge 0.4 -and $d -lt 4.0) {
      Click-Norm $r.x $r.y 300
    }
  }
}

# ============================================================================
# 0. ROOT SCREEN
# ============================================================================
Unwind-AllModals
Open-AppsTab 'PRIMARY'
Click-Norm 0.686 0.340 500 # Map as clean root
$rootBmp = Capture-Frame
$script:rootSig = Get-MfwSig $rootBmp
Save-Node "root_split_map" $null "Root Split PFD + Map" "init" 0 0 100.0 $rootBmp
$rootBmp.Dispose()

# ============================================================================
# 1. TOP CNS BAR & SPLIT/FULL
# ============================================================================
Write-Host "`n--- 1. TOP CNS BAR ---"
# Full/Split toggle
$dFull = Probe-ChildClick "root_split_map" "top_full_pfd" "Full PFD Toggle" 0.935 0.155 $false $false $true
if ($dFull -ge 2.5) { Click-Norm 0.935 0.155 500 } # toggle back to Split

# COM 1 Standby + internal buttons (Menu, Find, Volume)
$dCom1 = Probe-ChildClick "root_split_map" "top_com1_stby" "COM 1 Standby Modal" 0.218 0.155 $false $false $false
if ($dCom1 -ge 2.5) {
  Probe-ChildClick "top_com1_stby" "top_com1_stby__menu" "COM 1 Options (≡)" 0.888 0.248 $true $false $false | Out-Null
  Probe-ChildClick "top_com1_stby" "top_com1_stby__find" "COM 1 Find" 0.848 0.386 $true $true $false | Out-Null
  Probe-ChildClick "top_com1_stby" "top_com1_stby__volume" "COM 1 Volume" 0.697 0.691 $true $false $false | Out-Null
  Unwind-AllModals
}

# NAV 1 Standby + internal buttons (Menu, Find, Volume)
$dNav1 = Probe-ChildClick "root_split_map" "top_nav1" "NAV 1 Standby Modal" 0.295 0.155 $false $false $false
if ($dNav1 -ge 2.5) {
  Probe-ChildClick "top_nav1" "top_nav1__menu" "NAV 1 Options (≡)" 0.888 0.248 $true $false $false | Out-Null
  Probe-ChildClick "top_nav1" "top_nav1__find" "NAV 1 Find" 0.848 0.386 $true $true $false | Out-Null
  Probe-ChildClick "top_nav1" "top_nav1__volume" "NAV 1 Volume" 0.697 0.691 $true $false $false | Out-Null
  Unwind-AllModals
}

# XPDR + internal buttons (Menu, Flight ID, Mode)
$dXpdr = Probe-ChildClick "root_split_map" "top_xpdr" "Transponder Control Modal" 0.642 0.155 $false $false $false
if ($dXpdr -ge 2.5) {
  Probe-ChildClick "top_xpdr" "top_xpdr__menu" "XPDR Options (≡)" 0.905 0.248 $true $false $false | Out-Null
  Probe-ChildClick "top_xpdr" "top_xpdr__flight_id" "XPDR Flight ID" 0.876 0.386 $true $false $false | Out-Null
  Probe-ChildClick "top_xpdr" "top_xpdr__mode" "XPDR Mode Picker" 0.876 0.456 $true $false $false | Out-Null
  Unwind-AllModals
}

# COM 2 Standby
Probe-ChildClick "root_split_map" "top_com2_stby" "COM 2 Standby Modal" 0.866 0.155 $true $false $false | Out-Null
Unwind-AllModals

# EMER Top Button + internal Menu & Change Airport
$dEmer = Probe-ChildClick "root_split_map" "top_emer" "Emergency Modal" 0.068 0.155 $false $false $false
if ($dEmer -ge 2.5) {
  Probe-ChildClick "top_emer" "top_emer__menu" "Emergency Options (≡)" 0.908 0.248 $true $false $false | Out-Null
  Probe-ChildClick "top_emer" "top_emer__change_apt" "Emergency Change Airport" 0.885 0.305 $true $false $false | Out-Null
  Unwind-AllModals
}

# ============================================================================
# 2. PFD DIRECT-TOUCH ZONES & LEFT PFW MENU
# ============================================================================
Write-Host "`n--- 2. PFD DIRECT-TOUCH & PFW MENU ---"
Probe-ChildClick "root_split_map" "pfd_touch_ias" "PFD Touch IAS Bug" 0.198 0.246 $true $false $false | Out-Null
Probe-ChildClick "root_split_map" "pfd_touch_alt" "PFD Touch ALT Bug" 0.491 0.246 $true $false $false | Out-Null
Probe-ChildClick "root_split_map" "pfd_touch_baro" "PFD Touch Baro" 0.491 0.534 $true $false $false | Out-Null
Probe-ChildClick "root_split_map" "pfd_touch_hdg" "PFD Touch HDG Bug" 0.282 0.511 $true $false $false | Out-Null
Probe-ChildClick "root_split_map" "pfd_touch_dtk" "PFD Touch DTK/CRS" 0.409 0.511 $true $false $false | Out-Null
Probe-ChildClick "root_split_map" "pfd_touch_hsi" "PFD Touch HSI Center" 0.346 0.680 $true $false $false | Out-Null
Probe-ChildClick "root_split_map" "pfd_touch_afcs" "PFD Touch AFCS FMA" 0.346 0.205 $true $false $false | Out-Null
Unwind-AllModals

# Left MENU -> PFW Menu & every row
$dPfw = Probe-ChildClick "root_split_map" "pfw_menu" "PFW Menu (Left MENU)" 0.270 0.906 $false $false $false
if ($dPfw -ge 2.5) {
  Probe-MenuRows "pfw_menu" @(
    @{ id = "cdi"; label = "CDI Picker"; x = 0.758; y = 0.410; scroll = $false },
    @{ id = "obs"; label = "OBS Toggle"; x = 0.758; y = 0.472; restoreToggle = $true },
    @{ id = "timer"; label = "Timer Popup"; x = 0.758; y = 0.545; scroll = $false },
    @{ id = "minimums"; label = "Minimums Editor"; x = 0.758; y = 0.610; scroll = $false },
    @{ id = "svt"; label = "Synthetic Vision Picker"; x = 0.758; y = 0.682; scroll = $false },
    @{ id = "pfw_settings"; label = "PFW Settings"; x = 0.758; y = 0.752; scroll = $true }
  )
  Unwind-AllModals
}

# ============================================================================
# 3. BOTTOM STATUS BAR (TIMER & MESSAGES/SYSTEM TABS)
# ============================================================================
Write-Host "`n--- 3. BOTTOM STATUS BAR ---"
Probe-ChildClick "root_split_map" "status_timer" "Status Bar Timer" 0.390 0.812 $true $false $false | Out-Null
$dSys = Probe-ChildClick "root_split_map" "status_messages" "Messages Modal" 0.614 0.812 $false $false $false
if ($dSys -ge 2.5) {
  Probe-ChildClick "status_messages" "status_messages__alerts" "Messages -> Alerts" 0.896 0.316 $false $false $false | Out-Null
  Probe-ChildClick "status_messages" "status_messages__system" "Messages -> System" 0.896 0.383 $false $false $false | Out-Null
  Probe-ChildClick "status_messages" "status_messages__maint" "Messages -> Maint." 0.896 0.452 $false $false $false | Out-Null
  Probe-ChildClick "status_messages" "status_messages__connext" "Messages -> Connext" 0.896 0.520 $false $false $false | Out-Null
  Probe-ChildClick "status_messages" "status_messages__timers" "Messages -> Timers & MSG" 0.896 0.588 $false $false $false | Out-Null
  Unwind-AllModals
}

# ============================================================================
# 4. DIRECT-TO MODAL (ALL 4 TABS + PICKER + COURSE + INFO)
# ============================================================================
Write-Host "`n--- 4. DIRECT TO ---"
$dDto = Probe-ChildClick "root_split_map" "direct_to" "Direct To Modal" 0.652 0.906 $false $false $false
if ($dDto -ge 2.5) {
  Probe-ChildClick "direct_to" "direct_to__wpt_picker" "Direct To -> Ident Keypad" 0.725 0.382 $true $false $false | Out-Null
  Probe-ChildClick "direct_to" "direct_to__course_to" "Direct To -> Course To" 0.860 0.460 $true $false $false | Out-Null
  Probe-ChildClick "direct_to" "direct_to__tab_fpl" "Direct To -> Flight Plan Tab" 0.710 0.308 $false $false $false | Out-Null
  Probe-ChildClick "direct_to" "direct_to__tab_nrst" "Direct To -> Nearest Tab" 0.781 0.308 $false $false $false | Out-Null
  Probe-ChildClick "direct_to" "direct_to__tab_recent" "Direct To -> Recent Tab" 0.852 0.308 $false $false $false | Out-Null
  Unwind-AllModals
}

# ============================================================================
# 5. APPS -> PRIMARY (ALL 7 APPS + ALL TABS + ALL MENUS + SCROLLED MENUS)
# ============================================================================
Write-Host "`n--- 5. APPS -> PRIMARY ---"
# 5.1 MAP + Map Menu + all rows + Map Settings subpages
Open-AppsTab 'PRIMARY'
Probe-ChildClick "root_split_map" "app_map" "App: Map" 0.686 0.340 $false $false $false | Out-Null
$dMapM = Probe-ChildClick "app_map" "app_map__menu" "Map Menu" 0.732 0.906 $false $false $false
if ($dMapM -ge 2.5) {
  Probe-MenuRows "app_map__menu" @(
    @{ id = "overlay"; label = "Map Overlay Picker"; x = 0.758; y = 0.358 },
    @{ id = "vsd_toggle"; label = "VSD Toggle"; x = 0.758; y = 0.494; restoreToggle = $true },
    @{ id = "basemap"; label = "Basemap Picker"; x = 0.758; y = 0.556 },
    @{ id = "orientation"; label = "Map Orientation Picker"; x = 0.758; y = 0.618 },
    @{ id = "legend"; label = "Map Legend"; x = 0.695; y = 0.690; scroll = $true },
    @{ id = "overlay_details"; label = "Overlay Details"; x = 0.822; y = 0.690; scroll = $false },
    @{ id = "map_settings"; label = "Map Settings"; x = 0.758; y = 0.752; scroll = $true }
  )
  Unwind-AllModals
}

# 5.2 WAYPOINT INFO + ALL VERTICAL TABS + PICKER + MENU
Open-AppsTab 'PRIMARY'
Probe-ChildClick "root_split_map" "app_wpt" "App: Waypoint Info" 0.760 0.340 $false $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__picker" "Waypoint Ident Selector" 0.660 0.215 $true $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__tab_freq" "Waypoint -> Frequency" 0.923 0.370 $false $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__tab_rwy" "Waypoint -> Runway" 0.923 0.438 $false $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__tab_wx" "Waypoint -> Weather" 0.923 0.506 $false $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__tab_notam" "Waypoint -> NOTAMs" 0.923 0.576 $false $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__tab_dir" "Waypoint -> Directory" 0.923 0.645 $false $false $false | Out-Null
# Scroll right vertical tab strip to reach bottom tab(s) (Procedures / Charts)
Drag-Norm 0.923 0.64 0.923 0.30 8
Probe-ChildClick "app_wpt" "app_wpt__tab_bottom1" "Waypoint -> Bottom Tab 1" 0.923 0.645 $false $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__tab_bottom2" "Waypoint -> Bottom Tab 2" 0.923 0.705 $false $false $false | Out-Null
Probe-ChildClick "app_wpt" "app_wpt__menu" "Waypoint Info Menu" 0.732 0.906 $true $false $false | Out-Null
Unwind-AllModals

# 5.3 FLIGHT PLAN + ADD WPT + FIND + FPL MENU + SUBMENUS + SCROLLED FPL MENU
Open-AppsTab 'PRIMARY'
Probe-ChildClick "root_split_map" "app_fpl" "App: Flight Plan" 0.833 0.340 $false $false $false | Out-Null
$dAdd = Probe-ChildClick "app_fpl" "app_fpl__add_wpt" "FPL -> Add Waypoint" 0.680 0.585 $false $false $false
if ($dAdd -ge 2.5) {
  Probe-ChildClick "app_fpl__add_wpt" "app_fpl__add_wpt__find" "Add Waypoint -> Find" 0.895 0.385 $true $false $false | Out-Null
  Unwind-AllModals
}
$dFplM = Probe-ChildClick "app_fpl" "app_fpl__menu" "Flight Plan Menu" 0.732 0.906 $false $false $false
if ($dFplM -ge 2.5) {
  Probe-MenuRows "app_fpl__menu" @(
    @{ id = "catalog"; label = "Flight Plan Catalog"; x = 0.758; y = 0.502; scroll = $false },
    @{ id = "inset_type"; label = "Inset Type Picker"; x = 0.758; y = 0.572; scroll = $false },
    @{ id = "vnav_defaults"; label = "VNAV Defaults"; x = 0.758; y = 0.692; scroll = $false },
    @{ id = "edit_data_fields"; label = "Edit Data Fields"; x = 0.758; y = 0.752; scroll = $false }
  )
  Scroll-CapturePages "app_fpl__menu" "app_fpl" "Flight Plan Menu" 0.758 3
  Unwind-AllModals
}

# 5.4 TRAFFIC + TRAFFIC MENU (ALL ROWS + SCROLLED)
Open-AppsTab 'PRIMARY'
Probe-ChildClick "root_split_map" "app_traffic" "App: Traffic" 0.686 0.425 $false $false $false | Out-Null
$dTfcM = Probe-ChildClick "app_traffic" "app_traffic__menu" "Traffic Menu" 0.732 0.906 $false $false $false
if ($dTfcM -ge 2.5) {
  Probe-MenuRows "app_traffic__menu" @(
    @{ id = "alt_range"; label = "Traffic Altitude Range"; x = 0.758; y = 0.326 },
    @{ id = "motion_vec"; label = "Motion Vector Picker"; x = 0.758; y = 0.388 },
    @{ id = "motion_dur"; label = "Motion Vector Duration"; x = 0.758; y = 0.448 },
    @{ id = "target_alt"; label = "Target Altitude Picker"; x = 0.758; y = 0.508 }
  )
  Scroll-CapturePages "app_traffic__menu" "app_traffic" "Traffic Menu" 0.758 3
  Unwind-AllModals
}

# 5.5 WEATHER + WEATHER MENU (ALTITUDE + SCROLLED PAGES)
Open-AppsTab 'PRIMARY'
Probe-ChildClick "root_split_map" "app_weather" "App: Weather" 0.760 0.425 $false $false $false | Out-Null
$dWxM = Probe-ChildClick "app_weather" "app_weather__menu" "FIS-B Weather Menu" 0.732 0.906 $false $false $false
if ($dWxM -ge 2.5) {
  Probe-ChildClick "app_weather__menu" "app_weather__menu__alt" "Weather Altitude Picker" 0.758 0.305 $true $false $false | Out-Null
  Scroll-CapturePages "app_weather__menu" "app_weather" "FIS-B Weather Menu" 0.758 4
  Unwind-AllModals
}

# 5.6 NEAREST + TYPE PICKER + NEAREST MENU
Open-AppsTab 'PRIMARY'
Probe-ChildClick "root_split_map" "app_nearest" "App: Nearest" 0.833 0.425 $false $false $false | Out-Null
Probe-ChildClick "app_nearest" "app_nearest__type_picker" "Nearest Type Picker" 0.705 0.475 $true $false $false | Out-Null
$dNrstM = Probe-ChildClick "app_nearest" "app_nearest__menu" "Nearest Menu" 0.732 0.906 $false $false $false
if ($dNrstM -ge 2.5) {
  Probe-MenuRows "app_nearest__menu" @(
    @{ id = "rwy_surface"; label = "Runway Surface Picker"; x = 0.758; y = 0.420 },
    @{ id = "min_rwy_len"; label = "MIN RWY Length Editor"; x = 0.758; y = 0.486 }
  )
  Unwind-AllModals
}

# 5.7 ENGINE + MAIN (MODE PICKER) + FUEL TAB (EXACT COORD 0.670, 0.222) + ENGINE MENU
Open-AppsTab 'PRIMARY'
Probe-ChildClick "root_split_map" "app_engine" "App: Engine (Main)" 0.686 0.506 $false $false $false | Out-Null
Probe-ChildClick "app_engine" "app_engine__mode" "Engine Mode Picker" 0.649 0.312 $true $false $false | Out-Null
Probe-ChildClick "app_engine" "app_engine__fuel_tab" "Engine -> Fuel Tab" 0.670 0.222 $false $false $false | Out-Null
Probe-ChildClick "app_engine__fuel_tab" "app_engine__menu" "Engine Menu" 0.732 0.906 $true $false $false | Out-Null
Unwind-AllModals

# ============================================================================
# 6. APPS -> QUICK ACTIONS (ALL 7 TILES!)
# ============================================================================
Write-Host "`n--- 6. APPS -> QUICK ACTIONS ---"
# 6.1 PROC + Departure / Arrival / Approach pickers
Open-AppsTab 'QUICK'
$dProc = Probe-ChildClick "root_split_map" "quick_proc" "Quick Action: PROC" 0.760 0.340 $false $false $false
if ($dProc -ge 2.5) {
  Probe-ChildClick "quick_proc" "quick_proc__dep" "Procedures -> Departure" 0.758 0.305 $true $false $false | Out-Null
  Probe-ChildClick "quick_proc" "quick_proc__arr" "Procedures -> Arrival" 0.758 0.380 $true $false $false | Out-Null
  Probe-ChildClick "quick_proc" "quick_proc__apr" "Procedures -> Approach" 0.758 0.452 $true $false $false | Out-Null
  Unwind-AllModals
}

# 6.2 Inhibits
Open-AppsTab 'QUICK'
Probe-ChildClick "root_split_map" "quick_inhibits" "Quick Action: Inhibits" 0.833 0.340 $false $true $false | Out-Null
Unwind-AllModals

# 6.3 Radios
Open-AppsTab 'QUICK'
$dRad = Probe-ChildClick "root_split_map" "quick_radios" "Quick Action: Radios" 0.686 0.425 $false $true $false
if ($dRad -ge 2.5) {
  Probe-ChildClick "quick_radios" "quick_radios__menu" "Radios Menu" 0.732 0.906 $true $false $false | Out-Null
  Unwind-AllModals
}

# 6.4 Autopilot
Open-AppsTab 'QUICK'
$dAp = Probe-ChildClick "root_split_map" "quick_autopilot" "Quick Action: Autopilot" 0.760 0.425 $false $true $false
if ($dAp -ge 2.5) {
  Probe-ChildClick "quick_autopilot" "quick_autopilot__menu" "Autopilot Menu" 0.732 0.906 $true $false $false | Out-Null
  Unwind-AllModals
}

# 6.5 User WPTs
Open-AppsTab 'QUICK'
$dUw = Probe-ChildClick "root_split_map" "quick_user_wpts" "Quick Action: User WPTs" 0.833 0.425 $false $true $false
if ($dUw -ge 2.5) {
  Probe-ChildClick "quick_user_wpts" "quick_user_wpts__menu" "User WPTs Menu" 0.732 0.906 $true $false $false | Out-Null
  Unwind-AllModals
}

# ============================================================================
# 7. APPS -> SETTINGS & TOOLS (ALL 11 TILES + SCROLL + MENU!)
# ============================================================================
Write-Host "`n--- 7. APPS -> SETTINGS & TOOLS ---"
$settingsTiles = @(
  @{ id = "settings_connectivity"; label = "Settings: Connectivity"; x = 0.686; y = 0.340; scroll = $true },
  @{ id = "settings_timers";       label = "Settings: Timers";       x = 0.760; y = 0.340; scroll = $false },
  @{ id = "settings_databases";    label = "Settings: Databases";    x = 0.833; y = 0.340; scroll = $true },
  @{ id = "settings_lru_info";     label = "Settings: LRU Info";     x = 0.686; y = 0.425; scroll = $true },
  @{ id = "settings_sensors";      label = "Settings: Sensors";      x = 0.833; y = 0.425; scroll = $true },
  @{ id = "settings_display";      label = "Settings: Display";      x = 0.686; y = 0.506; scroll = $true },
  @{ id = "settings_units_time";   label = "Settings: Units & Time"; x = 0.760; y = 0.506; scroll = $true },
  @{ id = "settings_alerts";       label = "Settings: Alerts";       x = 0.833; y = 0.506; scroll = $true },
  @{ id = "settings_simulator";    label = "Settings: Simulator";    x = 0.686; y = 0.588; scroll = $true },
  @{ id = "settings_brightness";   label = "Settings: Brightness";   x = 0.760; y = 0.588; scroll = $false }
)

foreach ($tile in $settingsTiles) {
  Open-AppsTab 'SETTINGS'
  $d = Probe-ChildClick "root_split_map" $tile.id $tile.label $tile.x $tile.y $false $tile.scroll $false
  if ($d -ge 2.5) {
    # Check if this Settings screen also has a Right MENU
    Probe-ChildClick $tile.id "$($tile.id)__menu" "$($tile.label) -> Menu" 0.732 0.906 $true $false $false | Out-Null
    Unwind-AllModals
  }
}

# Screen Clean last (uses BACK to exit touch-lock safely)
if (-not $SkipScreenClean) {
  Open-AppsTab 'SETTINGS'
  Probe-ChildClick "root_split_map" "settings_screen_clean" "Settings: Screen Clean" 0.760 0.425 $true $false $true | Out-Null
  Unwind-AllModals
}

# Return cleanly to Map
Open-AppsTab 'PRIMARY'
Click-Norm 0.686 0.340 400

# ============================================================================
# 8. WRITE FULL TREE JSON + MARKDOWN SUMMARY
# ============================================================================
$treeObj = [PSCustomObject]@{
  capturedAt = (Get-Date).ToString("o")
  windowSize = "$($win.ClientWidth)x$($win.ClientHeight)"
  totalNodes = $script:nodes.Count
  totalEdges = $script:edges.Count
  nodes = $script:nodes
  edges = $script:edges
}
$jsonPath = Join-Path $outDir "submenu_tree.json"
$treeObj | ConvertTo-Json -Depth 6 | Set-Content -Encoding UTF8 -Path $jsonPath

$mdLines = New-Object System.Collections.ArrayList
[void]$mdLines.Add("# Garmin AXIS Trainer Exhaustive Submenu Tree")
[void]$mdLines.Add("")
[void]$mdLines.Add("- Captured: $($treeObj.capturedAt)")
[void]$mdLines.Add("- Window: $($treeObj.windowSize)")
[void]$mdLines.Add("- Total Nodes: $($treeObj.totalNodes) | Total Edges: $($treeObj.totalEdges)")
[void]$mdLines.Add("")
foreach ($e in $script:edges) {
  [void]$mdLines.Add(('- `{0}` --[{1} @ ({2:F3},{3:F3}) {4} diff={5}%]--> `{6}`' -f $e.from, $e.label, $e.normX, $e.normY, $e.kind, $e.diffPct, $e.to))
}
$mdPath = Join-Path $outDir "submenu_tree.md"
$mdLines | Set-Content -Encoding UTF8 -Path $mdPath

Write-Host ""
Write-Host "=========================================================="
Write-Host ("CRAWL COMPLETE! {0} screens & {1} tree edges saved to:" -f $script:nodes.Count, $script:edges.Count)
Write-Host "  $outDir"
Write-Host "  $jsonPath"
Write-Host "=========================================================="
