# Bob's eyes on the screen. Prints one JSON line whenever something changes:
#   fg      : the window in front (hwnd, title, process, class)
#   apps    : visible app windows (for "what's open" / closing apps)
# Commands arrive on stdin (one JSON per line): min | max | restore | close | minall | desktop
param([int]$BobPid = 0)
[Console]::InputEncoding = [Text.Encoding]::UTF8
[Console]::OutputEncoding = [Text.Encoding]::UTF8
Add-Type @"
using System; using System.Text; using System.Collections.Generic; using System.Runtime.InteropServices;
public class BobWin {
  public delegate bool EnumProc(IntPtr h, IntPtr p);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc f, IntPtr p);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int InternalGetWindowText(IntPtr h, StringBuilder s, int n); // never blocks on a hung app (GetWindowText does)
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetWindow(IntPtr h, uint cmd);
  [DllImport("user32.dll")] public static extern int GetWindowLong(IntPtr h, int i);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint msg, IntPtr w, IntPtr l);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out int v, int size);
  [DllImport("user32.dll")] public static extern int GetSystemMetrics(int i);
  [DllImport("user32.dll")] static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  delegate bool MonProc(IntPtr m, IntPtr dc, ref RECT r, IntPtr p);
  [DllImport("user32.dll")] static extern bool EnumDisplayMonitors(IntPtr dc, IntPtr clip, MonProc f, IntPtr p);
  [DllImport("user32.dll")] public static extern bool GetLayeredWindowAttributes(IntPtr h, out uint k, out byte a, out uint f);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  public static string Text(IntPtr h) { var s = new StringBuilder(512); InternalGetWindowText(h, s, 512); return s.ToString(); }
  public static string Cls(IntPtr h) { var s = new StringBuilder(256); GetClassName(h, s, 256); return s.ToString(); }
  public static uint Pid(IntPtr h) { uint p; GetWindowThreadProcessId(h, out p); return p; }
  public static bool Cloaked(IntPtr h) { int v; return DwmGetWindowAttribute(h, 14, out v, 4) == 0 && v != 0; }
  // screens this window is really on ("x,y" of each one's corner in real pixels), so Bob only minds the windows on his own
  public static string[] Screens(IntPtr h) {
    var on = new List<string>(); IntPtr old = SetThreadDpiAwarenessContext((IntPtr)(-4));
    try { RECT w; if (GetWindowRect(h, out w)) EnumDisplayMonitors(IntPtr.Zero, IntPtr.Zero, (IntPtr m, IntPtr dc, ref RECT r, IntPtr p) => {
      if (Math.Min(w.R, r.R) - Math.Max(w.L, r.L) >= 120 && Math.Min(w.B, r.B) - Math.Max(w.T, r.T) >= 80) on.Add(r.L + "," + r.T); return true; }, IntPtr.Zero);
    } finally { if (old != IntPtr.Zero) SetThreadDpiAwarenessContext(old); }
    return on.ToArray();
  }
  // real app windows the user would see: visible, not minimized, not cloaked, no owner, not a tool window, has a title
  public static List<IntPtr> AppWindows(uint skipPid) {
    var list = new List<IntPtr>();
    EnumWindows((h, p) => {
      if (!IsWindowVisible(h) || IsIconic(h) || Cloaked(h)) return true;
      if (GetWindow(h, 4) != IntPtr.Zero) return true;                 // owned popup
      if ((GetWindowLong(h, -20) & 0x80) != 0) return true;             // WS_EX_TOOLWINDOW
      if (Pid(h) == skipPid) return true;                               // Bob himself
      string c = Cls(h);
      if (c == "Progman" || c == "WorkerW" || c == "Shell_TrayWnd" || c == "Shell_SecondaryTrayWnd") return true;
      if (Text(h).Length == 0) return true;
      RECT r; GetWindowRect(h, out r);
      int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
      int w = Math.Min(r.R, vx + vw) - Math.Max(r.L, vx), hh = Math.Min(r.B, vy + vh) - Math.Max(r.T, vy);
      if (w < 120 || hh < 80) return true;                              // off screen / tiny
      int ex = GetWindowLong(h, -20);
      if ((ex & 0x80000) != 0) { uint k, f; byte a; if (GetLayeredWindowAttributes(h, out k, out a, out f) && (f & 2) != 0 && a == 0) return true; } // fully transparent
      list.Add(h); return true;
    }, IntPtr.Zero);
    return list;
  }
}
"@
$procName = @{}
function PName([uint32]$p) { if (-not $procName.ContainsKey($p)) { try { $procName[$p] = (Get-Process -Id $p -ErrorAction Stop).ProcessName } catch { $procName[$p] = '' } }; $procName[$p] }

# commands on a background runspace-free loop: we poll stdin without blocking
$reader = [System.IO.StreamReader]::new([Console]::OpenStandardInput(), [Text.Encoding]::UTF8)
$pending = $reader.ReadLineAsync()
$last = ''; $lastAt = [DateTime]::Now
while ($true) {
  if ($pending.IsCompleted) {
    $line = $pending.Result
    if ($line -eq $null) { break }
    try {
      $c = $line | ConvertFrom-Json
      $h = [IntPtr][int64]$c.hwnd
      switch ($c.cmd) {
        'min'     { [void][BobWin]::ShowWindowAsync($h, 6) }
        'max'     { [void][BobWin]::ShowWindowAsync($h, 3) }
        'restore' { [void][BobWin]::ShowWindowAsync($h, 9); [void][BobWin]::SetForegroundWindow($h) }
        'close'   { [void][BobWin]::PostMessage($h, 0x0010, [IntPtr]::Zero, [IntPtr]::Zero) }
        'minall'  { (New-Object -ComObject Shell.Application).MinimizeAll() }
        'desktop' { (New-Object -ComObject Shell.Application).ToggleDesktop() }
      }
    } catch {}
    $pending = $reader.ReadLineAsync()
  }
  $fg = [BobWin]::GetForegroundWindow()
  $fgPid = [BobWin]::Pid($fg); $fgCls = [BobWin]::Cls($fg)
  $apps = [BobWin]::AppWindows([uint32]$BobPid)
  $appList = @($apps | Select-Object -First 25 | ForEach-Object { @{ hwnd = [int64]$_; title = [BobWin]::Text($_); proc = (PName ([BobWin]::Pid($_))); max = [BobWin]::IsZoomed($_); on = @([BobWin]::Screens($_)) } })
  $out = @{ fg = @{ hwnd = [int64]$fg; title = [BobWin]::Text($fg); proc = (PName $fgPid); cls = $fgCls; bob = ($fgPid -eq $BobPid) }; apps = $appList } | ConvertTo-Json -Compress -Depth 4
  if ($out -ne $last -or ([DateTime]::Now - $lastAt).TotalSeconds -ge 3) { [Console]::Out.WriteLine($out); [Console]::Out.Flush(); $last = $out; $lastAt = [DateTime]::Now } # heartbeat every 3s so Bob can tell if this got stuck
  Start-Sleep -Milliseconds 500
}
