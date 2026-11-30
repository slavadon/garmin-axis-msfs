param(
  [ValidateSet('list', 'capture', 'click', 'drag', 'wheel', 'key')]
  [string]$Action = 'list',
  [string]$ProcessPattern = 'axis_simulator|PilotLauncher',
  [string]$TitlePattern = '.',
  [long]$Handle = 0,
  [string]$OutPath = 'captures\trainer.png',
  [double]$NormX = 0.5,
  [double]$NormY = 0.5,
  [double]$ToNormX = 0.5,
  [double]$ToNormY = 0.5,
  [int]$WheelDelta = 120,
  [int]$HoldMs = 60,
  [string]$SendKeys = ''
)

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

Add-Type @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text;

public class AxisWin32V2 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("user32.dll")]
    public static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool PrintWindow(IntPtr hWnd, IntPtr hdcBlt, uint nFlags);

    [DllImport("user32.dll")]
    public static extern bool SetCursorPos(int X, int Y);

    [DllImport("user32.dll")]
    public static extern void mouse_event(uint dwFlags, int dx, int dy, int dwData, UIntPtr dwExtraInfo);

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT { public int Left, Top, Right, Bottom; }

    [StructLayout(LayoutKind.Sequential)]
    public struct POINT { public int X, Y; }

    public class WinInfo {
        public long Handle;
        public uint Pid;
        public string ProcessName;
        public string Title;
        public string ClassName;
        public int Left, Top, Width, Height;
        public int ClientLeft, ClientTop, ClientWidth, ClientHeight;
    }

    public static List<WinInfo> FindWindows(string procPattern, string titlePattern) {
        SetProcessDPIAware();
        var list = new List<WinInfo>();
        var procRx = new System.Text.RegularExpressions.Regex(procPattern, System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        var titleRx = new System.Text.RegularExpressions.Regex(titlePattern, System.Text.RegularExpressions.RegexOptions.IgnoreCase);
        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd)) return true;
            uint pid;
            GetWindowThreadProcessId(hWnd, out pid);
            string procName = "";
            try { procName = Process.GetProcessById((int)pid).ProcessName; } catch { return true; }
            if (!procRx.IsMatch(procName)) return true;

            var sb = new StringBuilder(512);
            GetWindowText(hWnd, sb, sb.Capacity);
            string title = sb.ToString();
            if (!titleRx.IsMatch(title)) return true;

            RECT r;
            GetWindowRect(hWnd, out r);
            RECT cr;
            GetClientRect(hWnd, out cr);
            if ((cr.Right - cr.Left) < 200 || (cr.Bottom - cr.Top) < 150) return true;

            var cls = new StringBuilder(256);
            GetClassName(hWnd, cls, cls.Capacity);
            POINT pt = new POINT { X = 0, Y = 0 };
            ClientToScreen(hWnd, ref pt);

            list.Add(new WinInfo {
                Handle = hWnd.ToInt64(),
                Pid = pid,
                ProcessName = procName,
                Title = title,
                ClassName = cls.ToString(),
                Left = r.Left, Top = r.Top, Width = r.Right - r.Left, Height = r.Bottom - r.Top,
                ClientLeft = pt.X, ClientTop = pt.Y, ClientWidth = cr.Right - cr.Left, ClientHeight = cr.Bottom - cr.Top
            });
            return true;
        }, IntPtr.Zero);
        return list;
    }

    public const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    public const uint MOUSEEVENTF_LEFTUP = 0x0004;
    public const uint MOUSEEVENTF_WHEEL = 0x0800;
}
"@

$wins = [AxisWin32V2]::FindWindows($ProcessPattern, $TitlePattern)

if ($Action -eq 'list') {
  $wins | ConvertTo-Json -Depth 3
  exit 0
}

if ($wins.Count -eq 0) {
  Write-Error "No visible Garmin AXIS window matching process '$ProcessPattern' found."
  exit 1
}

$win = if ($Handle -ne 0) {
  $wins | Where-Object { $_.Handle -eq $Handle } | Select-Object -First 1
} else {
  # Prefer axis_simulator over PilotLauncher if standalone, otherwise largest matching window
  $axisWins = @($wins | Where-Object { $_.ProcessName -match 'axis_simulator' })
  if ($axisWins.Count -gt 0) {
    $axisWins | Sort-Object { $_.ClientWidth * $_.ClientHeight } -Descending | Select-Object -First 1
  } else {
    $wins | Sort-Object { $_.ClientWidth * $_.ClientHeight } -Descending | Select-Object -First 1
  }
}

if (-not $win) {
  Write-Error "Requested window handle $Handle not found."
  exit 1
}

$hwnd = [IntPtr]$win.Handle

if ($Action -eq 'capture') {
  $dir = Split-Path -Parent $OutPath
  if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }

  $w = [Math]::Max(1, $win.ClientWidth)
  $h = [Math]::Max(1, $win.ClientHeight)

  # Bring AXIS window to foreground and capture via CopyFromScreen so DirectX/OpenGL rendering is 100% crisp
  [AxisWin32V2]::SetForegroundWindow($hwnd) | Out-Null
  Start-Sleep -Milliseconds 180

  $clientBmp = New-Object System.Drawing.Bitmap($w, $h)
  $cg = [System.Drawing.Graphics]::FromImage($clientBmp)
  $cg.CopyFromScreen($win.ClientLeft, $win.ClientTop, 0, 0, (New-Object System.Drawing.Size($w, $h)))
  $cg.Dispose()

  $clientBmp.Save($OutPath, [System.Drawing.Imaging.ImageFormat]::Png)
  $clientBmp.Dispose()

  [PSCustomObject]@{
    ok = $true
    process = $win.ProcessName
    window = $win.Title
    width = $w
    height = $h
    path = (Resolve-Path $OutPath).Path
  } | ConvertTo-Json -Compress
  exit 0
}

[AxisWin32V2]::SetForegroundWindow($hwnd) | Out-Null
Start-Sleep -Milliseconds 80

$absX = [int]($win.ClientLeft + $win.ClientWidth * $NormX)
$absY = [int]($win.ClientTop + $win.ClientHeight * $NormY)

if ($Action -eq 'click') {
  [AxisWin32V2]::SetCursorPos($absX, $absY) | Out-Null
  Start-Sleep -Milliseconds 30
  [AxisWin32V2]::mouse_event([AxisWin32V2]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
  Start-Sleep -Milliseconds $HoldMs
  [AxisWin32V2]::mouse_event([AxisWin32V2]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
  Write-Output (@{ ok = $true; action = 'click'; x = $absX; y = $absY } | ConvertTo-Json -Compress)
}
elseif ($Action -eq 'drag') {
  $toX = [int]($win.ClientLeft + $win.ClientWidth * $ToNormX)
  $toY = [int]($win.ClientTop + $win.ClientHeight * $ToNormY)
  [AxisWin32V2]::SetCursorPos($absX, $absY) | Out-Null
  Start-Sleep -Milliseconds 30
  [AxisWin32V2]::mouse_event([AxisWin32V2]::MOUSEEVENTF_LEFTDOWN, 0, 0, 0, [UIntPtr]::Zero)
  for ($i = 1; $i -le 12; $i++) {
    $ix = [int]($absX + ($toX - $absX) * ($i / 12.0))
    $iy = [int]($absY + ($toY - $absY) * ($i / 12.0))
    [AxisWin32V2]::SetCursorPos($ix, $iy) | Out-Null
    Start-Sleep -Milliseconds 15
  }
  [AxisWin32V2]::mouse_event([AxisWin32V2]::MOUSEEVENTF_LEFTUP, 0, 0, 0, [UIntPtr]::Zero)
  Write-Output (@{ ok = $true; action = 'drag'; from = @($absX, $absY); to = @($toX, $toY) } | ConvertTo-Json -Compress)
}
elseif ($Action -eq 'wheel') {
  [AxisWin32V2]::SetCursorPos($absX, $absY) | Out-Null
  Start-Sleep -Milliseconds 30
  [AxisWin32V2]::mouse_event([AxisWin32V2]::MOUSEEVENTF_WHEEL, 0, 0, $WheelDelta, [UIntPtr]::Zero)
  Write-Output (@{ ok = $true; action = 'wheel'; delta = $WheelDelta } | ConvertTo-Json -Compress)
}
elseif ($Action -eq 'key') {
  [System.Windows.Forms.SendKeys]::SendWait($SendKeys)
  Write-Output (@{ ok = $true; action = 'key'; keys = $SendKeys } | ConvertTo-Json -Compress)
}
