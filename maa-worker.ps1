# maa-worker.ps1 - MaaCore C-API bridge over a JSON line protocol.
# ASCII only: PowerShell 5.1 reads a BOM-less .ps1 as ANSI, so install paths arrive as parameters.
# stdout/stderr must stay clean: MaaCore logs go to <userDir>\debug\asst.log, callbacks are queued.
param([Parameter(Mandatory=$true)][string]$MaaDir)

$ErrorActionPreference = 'Stop'
$MAA_DIR = $MaaDir
$env:PATH = "$MAA_DIR;$env:PATH"
Add-Type -AssemblyName System.Drawing

$src = @'
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Text;

public static class Maa {
  [UnmanagedFunctionPointer(CallingConvention.Cdecl)]
  public delegate void Cb(int msg, IntPtr details, IntPtr custom);

  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern IntPtr AsstGetVersion();
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern IntPtr AsstCreate();
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern IntPtr AsstCreateEx(Cb cb, IntPtr custom);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern void AsstDestroy(IntPtr h);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstLoadResource([MarshalAs(UnmanagedType.LPUTF8Str)] string dir);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstConnect(IntPtr h, [MarshalAs(UnmanagedType.LPUTF8Str)] string adb, [MarshalAs(UnmanagedType.LPUTF8Str)] string address, [MarshalAs(UnmanagedType.LPUTF8Str)] string config);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstConnected(IntPtr h);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstAsyncScreencap(IntPtr h, [MarshalAs(UnmanagedType.U1)] bool block);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern ulong AsstGetImage(IntPtr h, IntPtr buff, ulong size);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstStart(IntPtr h);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstStop(IntPtr h);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstRunning(IntPtr h);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern int AsstAppendTask(IntPtr h, [MarshalAs(UnmanagedType.LPUTF8Str)] string type, [MarshalAs(UnmanagedType.LPUTF8Str)] string param);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)][return: MarshalAs(UnmanagedType.U1)] static extern bool AsstAttachWindow(IntPtr h, IntPtr hwnd, ulong screencap, ulong mouse, ulong keyboard);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern int AsstAsyncAttachWindow(IntPtr h, IntPtr hwnd, ulong screencap, ulong mouse, ulong keyboard, [MarshalAs(UnmanagedType.U1)] bool block);
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT2 r);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern void mouse_event(uint f, int dx, int dy, uint d, IntPtr e);
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  public const uint MOUSEEVENTF_LEFTDOWN = 0x0002, MOUSEEVENTF_LEFTUP = 0x0004;
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  public static void SetForegroundWindowForClick(long hwnd) {
    try { SetForegroundWindow(new IntPtr(hwnd)); } catch { }
  }
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  public static bool WindowAlive(long h) { try { return IsWindow(new IntPtr(h)); } catch { return false; } }
  public static long Foreground() { try { return GetForegroundWindow().ToInt64(); } catch { return 0; } }
  // NCC search: find a grayscale template inside a grayscale ROI. Pure managed code,
  // no OpenCV: MAA's own matcher is cv::matchTemplate, this is the same idea in C#.
  public static double[] MatchNcc(byte[] screen, int sw, int sh, byte[] templ, int tw, int th, int rx, int ry, int rw, int rh) {
    if (tw <= 0 || th <= 0 || rw < tw || rh < th) return null;
    int ex = rx + rw - tw; int ey = ry + rh - th;
    if (rx < 0) rx = 0; if (ry < 0) ry = 0;
    if (ex > sw - tw) ex = sw - tw; if (ey > sh - th) ey = sh - th;
    double tSum = 0, tSq = 0;
    for (int i = 0; i < tw * th; i++) { tSum += templ[i]; tSq += (double)templ[i] * templ[i]; }
    double tMean = tSum / (tw * th);
    double tVar = tSq - tSum * tSum / (tw * th);
    double best = -2; int bx = rx, by = ry;
    for (int y = ry; y <= ey; y++) {
      for (int x = rx; x <= ex; x++) {
        double sSum = 0, sSq = 0, dot = 0;
        for (int j = 0; j < th; j++) {
          int row = (y + j) * sw + x;
          for (int i = 0; i < tw; i++) {
            int v = screen[row + i];
            sSum += v; sSq += (double)v * v; dot += (double)v * templ[j * tw + i];
          }
        }
        int n = tw * th;
        double sVar = sSq - sSum * sSum / n;
        double denom = Math.Sqrt(Math.Max(1e-9, sVar) * Math.Max(1e-9, tVar));
        double ncc = (dot - sSum * tMean) / denom;
        if (ncc > best) { best = ncc; bx = x; by = y; }
      }
    }
    return new double[] { best, bx, by, tw, th };
  }
  public static byte[] GrayBytes(System.Drawing.Bitmap bmp) {
    int w = bmp.Width, h = bmp.Height;
    byte[] outb = new byte[w * h];
    System.Drawing.Imaging.BitmapData bd = bmp.LockBits(new System.Drawing.Rectangle(0, 0, w, h),
      System.Drawing.Imaging.ImageLockMode.ReadOnly, System.Drawing.Imaging.PixelFormat.Format24bppRgb);
    try {
      int stride = bd.Stride;
      byte[] raw = new byte[stride * h];
      System.Runtime.InteropServices.Marshal.Copy(bd.Scan0, raw, 0, raw.Length);
      for (int y = 0; y < h; y++) {
        int o = y * stride;
        for (int x = 0; x < w; x++) {
          int i = o + x * 3;
          outb[y * w + x] = (byte)((raw[i] + raw[i + 1] + raw[i + 2]) / 3);
        }
      }
    } finally { bmp.UnlockBits(bd); }
    return outb;
  }
  public static void RealClick(int x, int y) { RealClick(x, y, 1); }
  public static void RealClick(int x, int y, int clicks) {
    if (clicks < 1) clicks = 1;
    MoveAbs(x, y);
    System.Threading.Thread.Sleep(70);
    for (int i = 0; i < clicks; i++) {
      mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, IntPtr.Zero);
      System.Threading.Thread.Sleep(45);
      mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, IntPtr.Zero);
      if (i < clicks - 1) System.Threading.Thread.Sleep(90);
    }
  }
  // Real mouse drag: down -> hold -> stepped move -> up.
  // MAA does the same via touch_down/touch_move/touch_up in Win32Controller::swipe,
  // but those primitives live in the C++ vtable, so we send the events ourselves.
  // Absolute move event: SetCursorPos only teleports the cursor and guarantees no
  // WM_MOUSEMOVE / Raw Input delta, so the game reads "press, release" as a click.
  // MOUSEEVENTF_MOVE|ABSOLUTE is what MAA's Seize input sends.
  public const uint MOUSEEVENTF_MOVE = 0x0001, MOUSEEVENTF_ABSOLUTE = 0x8000;
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  public static void MoveAbs(int x, int y) {
    int sw = GetSystemMetrics(0), sh = GetSystemMetrics(1);
    if (sw <= 1) sw = 2; if (sh <= 1) sh = 2;
    int nx = (int)Math.Round(x * 65535.0 / (sw - 1));
    int ny = (int)Math.Round(y * 65535.0 / (sh - 1));
    mouse_event(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE, nx, ny, 0, IntPtr.Zero);
  }
  public static void RealDrag(int x1, int y1, int x2, int y2, int holdMs, int steps, int stepMs) {
    RealDrag(x1, y1, x2, y2, holdMs, steps, stepMs, 400);
  }
  // SendInput-based absolute move: closer to the hardware layer than mouse_event,
  // which some games (DirectInput / Raw Input) simply ignore.
  [StructLayout(LayoutKind.Sequential)]
  public struct MOUSEINPUT { public int dx; public int dy; public uint mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)]
  public struct INPUT { public uint type; public MOUSEINPUT mi; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] p, int size);
  public static void MoveAbsInput(int x, int y) {
    int sw = GetSystemMetrics(0), sh = GetSystemMetrics(1);
    if (sw <= 1) sw = 2; if (sh <= 1) sh = 2;
    var inp = new INPUT[1];
    inp[0].type = 0;
    inp[0].mi.dx = (int)Math.Round(x * 65535.0 / (sw - 1));
    inp[0].mi.dy = (int)Math.Round(y * 65535.0 / (sh - 1));
    inp[0].mi.dwFlags = MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE;
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }
  public static void MouseBtnInput(uint flag) {
    var inp = new INPUT[1];
    inp[0].type = 0;
    inp[0].mi.dwFlags = flag;
    SendInput(1, inp, Marshal.SizeOf(typeof(INPUT)));
  }
  // dropMs: keep holding after reaching the target. Grab-style drags (cards, operators)
  // must pause on the target before release, otherwise the game reads it as a flick/cancel.
  public static void RealDrag(int x1, int y1, int x2, int y2, int holdMs, int steps, int stepMs, int dropMs) {
    if (steps < 1) steps = 1;
    MoveAbsInput(x1, y1);
    System.Threading.Thread.Sleep(90);
    MouseBtnInput(MOUSEEVENTF_LEFTDOWN);
    System.Threading.Thread.Sleep(holdMs);
    for (int i = 1; i <= steps; i++) {
      int x = x1 + (x2 - x1) * i / steps;
      int y = y1 + (y2 - y1) * i / steps;
      MoveAbsInput(x, y);
      System.Threading.Thread.Sleep(stepMs);
    }
    System.Threading.Thread.Sleep(dropMs);
    MouseBtnInput(MOUSEEVENTF_LEFTUP);
  }
  [StructLayout(LayoutKind.Sequential)] public struct RECT2 { public int Left; public int Top; public int Right; public int Bottom; }
  public static int[] ClientSize(long hwnd) {
    RECT2 r;
    if (!GetClientRect(new IntPtr(hwnd), out r)) return new int[] { 0, 0 };
    return new int[] { r.Right - r.Left, r.Bottom - r.Top };
  }
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern int AsstAsyncClick(IntPtr h, int x, int y, [MarshalAs(UnmanagedType.U1)] bool block);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern ulong AsstGetImageBgr(IntPtr h, IntPtr buff, ulong size);
  [DllImport("MaaCore.dll", CallingConvention = CallingConvention.Cdecl)] static extern void AsstLog([MarshalAs(UnmanagedType.LPUTF8Str)] string level, [MarshalAs(UnmanagedType.LPUTF8Str)] string msg);

  static Cb _cb = OnMsg;
  static readonly ConcurrentQueue<string> Q = new ConcurrentQueue<string>();

  static void OnMsg(int msg, IntPtr details, IntPtr custom) {
    Q.Enqueue(msg.ToString() + "\t" + Utf8(details));
  }

  public static string Utf8(IntPtr p) {
    if (p == IntPtr.Zero) return "";
    int len = 0;
    while (Marshal.ReadByte(p, len) != 0) len++;
    if (len == 0) return "";
    byte[] buf = new byte[len];
    Marshal.Copy(p, buf, 0, len);
    return Encoding.UTF8.GetString(buf);
  }

  public static string Version() { return Utf8(AsstGetVersion()); }
  public static bool Load(string dir) { return AsstLoadResource(dir); }
  public static IntPtr Create() {
    IntPtr h = AsstCreateEx(_cb, IntPtr.Zero);
    if (h == IntPtr.Zero) h = AsstCreate();
    return h;
  }
  public static void Destroy(IntPtr h) { if (h != IntPtr.Zero) AsstDestroy(h); }
  public static bool Connect(IntPtr h, string adb, string addr, string cfg) { return AsstConnect(h, adb, addr, cfg); }
  public static bool Connected(IntPtr h) { return AsstConnected(h); }
  public static bool Screencap(IntPtr h, bool block) { return AsstAsyncScreencap(h, block); }
  public static bool Start(IntPtr h) { return AsstStart(h); }
  public static bool Stop(IntPtr h) { return AsstStop(h); }
  public static bool Running(IntPtr h) { return AsstRunning(h); }
  public static int Append(IntPtr h, string type, string param) { return AsstAppendTask(h, type, param); }
  public static bool Attach(IntPtr h, long hwnd, ulong screencap, ulong mouse, ulong kb) {
    // GUI uses the sync call first; the async variant is only a fallback.
    if (AsstAttachWindow(h, new IntPtr(hwnd), screencap, mouse, kb)) return true;
    return AsstAsyncAttachWindow(h, new IntPtr(hwnd), screencap, mouse, kb, true) > 0;
  }
  public static int Click(IntPtr h, int x, int y) { return AsstAsyncClick(h, x, y, false); }
  public static void Log(string level, string msg) { AsstLog(level, msg); }

  public static byte[] Shot(IntPtr h) {
    ulong cap = 16UL * 1024 * 1024;
    IntPtr buf = Marshal.AllocHGlobal((int)cap);
    try {
      ulong got = AsstGetImage(h, buf, cap);
      if (got == 0 || got == ulong.MaxValue || got > cap) return null;
      byte[] outb = new byte[got];
      Marshal.Copy(buf, outb, 0, (int)got);
      return outb;
    } finally { Marshal.FreeHGlobal(buf); }
  }

  public static string[] Drain() {
    List<string> list = new List<string>();
    string s;
    while (Q.TryDequeue(out s)) list.Add(s);
    return list.ToArray();
  }
}
'@
if (-not ('Maa' -as [type])) {
  $refs = @('System.dll', 'System.Core.dll', 'System.Drawing.dll')
  Add-Type -TypeDefinition $src -ReferencedAssemblies $refs -ErrorAction Stop
}
# DPI-aware: otherwise GetClientRect/SetCursorPos use virtualized pixels and every click lands off-target
try { [void][Maa]::SetProcessDPIAware() } catch { }

$script:Handle = [IntPtr]::Zero

function Write-Line($obj) {
  # Write UTF-8 bytes straight to stdout: [Console]::OutputEncoding silently falls back
  # to the ANSI code page when this process has no console (spawned by a GUI host),
  # which turned every Chinese string into mojibake.
  $json = $obj | ConvertTo-Json -Depth 8 -Compress
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json + "`n")
  $stdout = [Console]::OpenStandardOutput()
  $stdout.Write($bytes, 0, $bytes.Length)
  $stdout.Flush()
}

function Get-AdbPath {
  return (Join-Path $MAA_DIR 'adb\platform-tools\adb.exe')
}

# --- hand: raw input through adb -------------------------------------------------
# MaaCore only exposes tasks, not individual touches. The model plays by taking a
# screenshot (1280x720) and pointing at it, so every coordinate is converted from the
# screenshot space into device pixels here.
$script:Adb = ''
$script:Addr = ''
$script:ShotW = 0
$script:ShotH = 0
$script:DevW = 0
$script:DevH = 0

function Invoke-Adb([string[]]$argv) {
  $adb = if ($script:Adb) { $script:Adb } else { Get-AdbPath }
  if (-not $script:Addr) { throw 'not connected: run connect first' }
  $all = @('-s', $script:Addr) + $argv
  $out = & $adb @all 2>&1
  $text = ($out | ForEach-Object { [string]$_ }) -join "`n"
  if ($LASTEXITCODE -ne 0) { throw "adb $($argv -join ' ') failed: $text" }
  return $text
}

function Get-DeviceSize {
  if ($script:DevW -gt 0 -and $script:DevH -gt 0) { return }
  $txt = Invoke-Adb @('shell', 'wm', 'size')
  $m = [regex]::Match($txt, '(\d+)x(\d+)')
  if (-not $m.Success) { throw "cannot parse wm size: $txt" }
  $w = [int]$m.Groups[1].Value
  $h = [int]$m.Groups[2].Value
  # wm size reports the physical panel (portrait on MuMu) while the game surface is
  # landscape; align the reported size with the screenshot orientation.
  Get-ShotSize
  if (($w -gt $h) -ne ($script:ShotW -gt $script:ShotH)) { $t = $w; $w = $h; $h = $t }
  $script:DevW = $w
  $script:DevH = $h
}

function Get-ShotSize {
  if ($script:ShotW -gt 0 -and $script:ShotH -gt 0) { return }
  [void][Maa]::Screencap($script:Handle, $true)
  Start-Sleep -Milliseconds 250
  $png = [Maa]::Shot($script:Handle)
  if (-not $png) { throw 'cannot probe screenshot size' }
  $bmp = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream (, $png)))
  $script:ShotW = $bmp.Width
  $script:ShotH = $bmp.Height
  $bmp.Dispose()
}

function Convert-ToDevice($x, $y) {
  Get-DeviceSize
  Get-ShotSize
  $dx = [int][math]::Round(([double]$x) * $script:DevW / $script:ShotW)
  $dy = [int][math]::Round(([double]$y) * $script:DevH / $script:ShotH)
  if ($dx -lt 0) { $dx = 0 }
  if ($dy -lt 0) { $dy = 0 }
  if ($dx -ge $script:DevW) { $dx = $script:DevW - 1 }
  if ($dy -ge $script:DevH) { $dy = $script:DevH - 1 }
  return @{ x = $dx; y = $dy }
}

function Handle-Op($req) {
  $op = [string]$req.op
  switch ($op) {
    'version' { return @{ ok = $true; version = [Maa]::Version(); dir = $MAA_DIR } }
    'load' {
      $ok = [Maa]::Load($MAA_DIR)
      return @{ ok = $ok; version = [Maa]::Version(); dir = $MAA_DIR }
    }
    'create' {
      if ($script:Handle -ne [IntPtr]::Zero) { [Maa]::Destroy($script:Handle) }
      $script:Handle = [Maa]::Create()
      return @{ ok = ($script:Handle -ne [IntPtr]::Zero); handle = $script:Handle.ToInt64() }
    }
    'connect' {
      if ($script:Handle -eq [IntPtr]::Zero) {
        $script:Handle = [Maa]::Create()
        if ($script:Handle -eq [IntPtr]::Zero) { throw 'AsstCreate returned null' }
      }
      $adb = if ($req.adb) { [string]$req.adb } else { Get-AdbPath }
      $addr = if ($req.address) { [string]$req.address } else { '127.0.0.1:16384' }
      $cfg = if ($req.config) { [string]$req.config } else { 'MuMuEmulator12' }
      $ok = [Maa]::Connect($script:Handle, $adb, $addr, $cfg)
      $deadline = (Get-Date).AddSeconds(40)
      while ($ok -and (Get-Date) -lt $deadline -and -not [Maa]::Connected($script:Handle)) {
        Start-Sleep -Milliseconds 400
      }
      $connected = [Maa]::Connected($script:Handle)
      if ($connected) {
        $script:Adb = $adb
        $script:Addr = $addr
        Get-DeviceSize
      }
      return @{ ok = $connected; connectReturned = $ok; address = $addr; config = $cfg; adb = $adb; deviceW = $script:DevW; deviceH = $script:DevH }
    }
    'connected' { return @{ ok = $true; connected = [Maa]::Connected($script:Handle) } }
    'attach' {
      # PC client: no adb, bind MaaCore to the game window instead
      # Always rebuild: a previous Win32 click can leave the old controller unusable.
      if ($script:Handle -ne [IntPtr]::Zero) {
        [Maa]::Destroy($script:Handle)
        $script:Handle = [IntPtr]::Zero
      }
      $script:Handle = [Maa]::Create()
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'AsstCreate returned null' }
      $hwnd = 0
      if ($req.hwnd) { $hwnd = [int64]$req.hwnd }
      elseif ($req.title) {
        $p = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -match [string]$req.title } | Select-Object -First 1
        if ($p) { $hwnd = [int64]$p.MainWindowHandle }
      }
      if ($hwnd -le 0) { throw 'attach needs a window handle (hwnd) or a matching title' }
      # Default: PrintWindow screencap + PostMessage input, so an occluded window still works
      $sc = if ($req.screencap) { [uint64]$req.screencap } else { [uint64]16 }
      $ms = if ($req.mouse) { [uint64]$req.mouse } else { [uint64]4 }
      $kb = if ($req.keyboard) { [uint64]$req.keyboard } else { [uint64]4 }
      $ok = [Maa]::Attach($script:Handle, $hwnd, $sc, $ms, $kb)
      $deadline = (Get-Date).AddSeconds(15)
      while ((Get-Date) -lt $deadline -and -not [Maa]::Connected($script:Handle)) {
        Start-Sleep -Milliseconds 300
      }
      $connected = [Maa]::Connected($script:Handle)
      if ($connected) {
        $script:ShotW = 0; $script:ShotH = 0
        $script:Addr = ''
        $script:Adb = ''
        $script:PcHwnd = $hwnd
        $script:AttachArgs = @{ hwnd = $hwnd; sc = $sc; ms = $ms; kb = $kb }
        $cs = [Maa]::ClientSize($hwnd)
        $script:ClientW = $cs[0]; $script:ClientH = $cs[1]
      }
      return @{ ok = $connected; attachReturned = $ok; hwnd = $hwnd; screencap = $sc; mouse = $ms; keyboard = $kb; clientW = $script:ClientW; clientH = $script:ClientH }
    }
    'click' {
      # PC only: AsstAsyncClick goes through Win32 messages, no adb
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'attach first' }
      $id = [Maa]::Click($script:Handle, [int]$req.x, [int]$req.y)
      return @{ ok = ($id -gt 0); asyncId = $id; x = [int]$req.x; y = [int]$req.y }
    }
    'shot' {
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect first' }
      [void][Maa]::Screencap($script:Handle, $true)
      Start-Sleep -Milliseconds 300
      $png = [Maa]::Shot($script:Handle)
      if (-not $png) { throw 'AsstGetImage returned no data (is the game visible?)' }
      $path = [string]$req.path
      if (-not $path) { $path = Join-Path $env:TEMP ('maa-{0}.png' -f (Get-Date -Format 'HHmmss-fff')) }
      $dir = Split-Path -Parent $path
      if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
      [System.IO.File]::WriteAllBytes($path, $png)
      if (-not $script:ShotW) {
        $bmp = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream (, $png)))
        $script:ShotW = $bmp.Width
        $script:ShotH = $bmp.Height
        $bmp.Dispose()
      }
      return @{ ok = $true; path = $path; bytes = $png.Length; w = $script:ShotW; h = $script:ShotH }
    }
    'screen' {
      Get-DeviceSize
      Get-ShotSize
      return @{ ok = $true; deviceW = $script:DevW; deviceH = $script:DevH; shotW = $script:ShotW; shotH = $script:ShotH }
    }
    'findwindow' {
      # Return the whole window list; the caller matches the title.
      # Matching here is unreliable: this process has no console, so stdin is decoded
      # with the ANSI code page and non-ASCII titles arrive mangled.
      $all = @()
      foreach ($p in (Get-Process | Where-Object { $_.MainWindowHandle -ne 0 })) {
        $all += @{ hwnd = [int64]$p.MainWindowHandle; title = [string]$p.MainWindowTitle; pid = $p.Id }
      }
      return @{ ok = $true; windows = @($all) }
    }
    'doctor' {
      # One-shot self check: every item carries ok + a hint the caller can print verbatim.
      $checks = @()
      $dll = Join-Path $MaaDir 'MaaCore.dll'
      $checks += @{ id = 'core-dll'; ok = (Test-Path $dll); detail = $dll; hint = 'MaaCore.dll missing: check installDir' }
      $resDir = Join-Path $MaaDir 'resource'
      $checks += @{ id = 'resource-dir'; ok = (Test-Path $resDir); detail = $resDir; hint = 'resource dir missing: MaaCore cannot recognize anything' }
      $tasks = Join-Path $resDir 'tasks\tasks.json'
      $checks += @{ id = 'tasks-json'; ok = (Test-Path $tasks); detail = $tasks; hint = 'tasks.json missing: task chain unusable' }
      $checks += @{ id = 'version'; ok = $true; detail = [Maa]::Version() }
      $mode = if ($script:Addr) { 'adb' } elseif ($script:PcHwnd) { 'pc' } else { 'none' }
      $checks += @{ id = 'connection-mode'; ok = ($mode -ne 'none'); detail = $mode; hint = 'not connected: maa_connect (adb) or maa_attach {title:...} (pc)' }
      $conn = $false
      if ($script:Handle -ne [IntPtr]::Zero) { $conn = [Maa]::Connected($script:Handle) }
      $checks += @{ id = 'connected'; ok = $conn; detail = $conn; hint = 'not connected or controller dead: attach again' }
      if ($script:PcHwnd) {
        $alive = [Maa]::WindowAlive($script:PcHwnd)
        $checks += @{ id = 'window-alive'; ok = $alive; detail = "hwnd=$($script:PcHwnd)"; hint = 'window gone: relaunch the client then attach' }
        $fg = [Maa]::Foreground()
        $isFg = ($fg -eq [int64]$script:PcHwnd)
        $checks += @{ id = 'foreground'; ok = $isFg; detail = "foreground=$fg"; hint = 'PC click/drag needs foreground focus: click the game window first' }
        if ($script:ClientW) {
          $ratio = [math]::Round([double]$script:ClientW / 1280.0, 3)
          $ratioY = [math]::Round([double]$script:ClientH / 720.0, 3)
          $checks += @{ id = 'resolution'; ok = ($ratio -eq $ratioY); detail = "client $($script:ClientW)x$($script:ClientH) shot 1280x720 -> x*$ratio y*$ratioY"; hint = 'not 16:9: clicks still work via per-axis scale, MAA task chain will warn' }
        }
      }
      if ($conn) {
        $sw2 = [System.Diagnostics.Stopwatch]::StartNew()
        [void][Maa]::Screencap($script:Handle, $true)
        $png = [Maa]::Shot($script:Handle)
        $sw2.Stop()
        $checks += @{ id = 'screencap'; ok = ($null -ne $png); detail = $(if ($png) { "$($sw2.ElapsedMilliseconds)ms, $($png.Length) bytes" } else { 'no image' }); hint = 'screencap failed: re-attach; pc can try screencap 16->8->1' }
      }
      $tplDir = 'D:\dddddds\maa-templates'
      $tpls = @()
      if (Test-Path $tplDir) { $tpls = @(Get-ChildItem $tplDir -Filter *.png -File) }
      $checks += @{ id = 'templates'; ok = ($tpls.Count -gt 0); detail = "$($tpls.Count) png @ $tplDir"; hint = 'no templates: use maa_learn, otherwise only raw coordinates' }
      $mani = Join-Path $tplDir 'manifest.json'
      $checks += @{ id = 'template-manifest'; ok = (Test-Path $mani); detail = $mani; hint = 'no manifest.json: other sessions cannot tell what the templates mean' }
      $bad = @($checks | Where-Object { -not $_.ok })
      return @{ ok = $true; mode = $mode; failed = $bad.Count; checks = @($checks) }
    }
    'list' {
      # Enumerate learned templates plus the manifest that says what each one means.
      $dir = if ($req.dir) { [string]$req.dir } else { 'D:\dddddds\maa-templates' }
      $items = @()
      if (Test-Path $dir) {
        foreach ($f in (Get-ChildItem $dir -Filter *.png -File)) {
          $items += @{ name = [System.IO.Path]::GetFileNameWithoutExtension($f.Name); bytes = $f.Length; modified = $f.LastWriteTime.ToString('yyyy-MM-dd HH:mm') }
        }
      }
      $manifestPath = Join-Path $dir 'manifest.json'
      $manifestText = ''
      if (Test-Path $manifestPath) { $manifestText = [System.IO.File]::ReadAllText($manifestPath, [System.Text.Encoding]::UTF8) }
      return @{ ok = $true; dir = $dir; count = $items.Count; templates = @($items); manifest = $manifestText }
    }
    'learn' {
      # Save the ROI of the current frame as a template (grayscale PNG) under templateDir.
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect or attach first' }
      $name = [string]$req.name
      if (-not $name) { throw 'learn needs a name' }
      [void][Maa]::Screencap($script:Handle, $true)
      Start-Sleep -Milliseconds 60
      $png = [Maa]::Shot($script:Handle)
      if (-not $png) { throw 'no image' }
      $src = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream (, $png)))
      $x = [int]$req.x; $y = [int]$req.y; $w = [int]$req.w; $h = [int]$req.h
      if ($w -le 0 -or $h -le 0) { throw 'learn needs x/y/w/h' }
      if ($x + $w -gt $src.Width) { $w = $src.Width - $x }
      if ($y + $h -gt $src.Height) { $h = $src.Height - $y }
      $crop = New-Object System.Drawing.Bitmap $w, $h
      $g = [System.Drawing.Graphics]::FromImage($crop)
      $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0,0,$w,$h), (New-Object System.Drawing.Rectangle $x,$y,$w,$h), 'Pixel')
      $g.Dispose()
      $dir = if ($req.dir) { [string]$req.dir } else { 'D:\dddddds\maa-templates' }
      if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
      $file = Join-Path $dir "$name.png"
      $crop.Save($file, [System.Drawing.Imaging.ImageFormat]::Png)
      $crop.Dispose(); $src.Dispose()
      return @{ ok = $true; name = $name; path = $file; w = $w; h = $h; from = @($x, $y) }
    }
    'match' {
      # Find a template in the current frame. roi is optional; defaults to the whole frame.
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect or attach first' }
      $name = [string]$req.name
      $file = [string]$req.path
      if (-not $file) {
        $dir = if ($req.dir) { [string]$req.dir } else { 'D:\dddddds\maa-templates' }
        $file = Join-Path $dir "$name.png"
      }
      if (-not (Test-Path $file)) { throw "template not found: $file" }
      [void][Maa]::Screencap($script:Handle, $true)
      Start-Sleep -Milliseconds 60
      $png = [Maa]::Shot($script:Handle)
      if (-not $png) { throw 'no image' }
      $screenImg = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream (, $png)))
      $templImg = [System.Drawing.Image]::FromFile($file)
      $sb = New-Object System.Drawing.Bitmap $screenImg.Width, $screenImg.Height, ([System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
      $gb = [System.Drawing.Graphics]::FromImage($sb)
      $gb.DrawImage($screenImg, 0, 0, $screenImg.Width, $screenImg.Height)
      $gb.Dispose()
      $screen = [Maa]::GrayBytes($sb)
      $templ = [Maa]::GrayBytes($templImg)
      $tw = $templImg.Width; $th = $templImg.Height
      $rx = if ($null -ne $req.rx) { [int]$req.rx } else { 0 }
      $ry = if ($null -ne $req.ry) { [int]$req.ry } else { 0 }
      $rw = if ($null -ne $req.rw) { [int]$req.rw } else { $screenImg.Width - $rx }
      $rh = if ($null -ne $req.rh) { [int]$req.rh } else { $screenImg.Height - $ry }
      $r = [Maa]::MatchNcc($screen, $screenImg.Width, $screenImg.Height, $templ, $tw, $th, $rx, $ry, $rw, $rh)
      $sb.Dispose(); $screenImg.Dispose(); $templImg.Dispose()
      if ($null -eq $r) { return @{ ok = $false; error = 'roi smaller than template' } }
      $score = [math]::Round($r[0], 4)
      $cx = [int]($r[1] + $r[3] / 2)
      $cy = [int]($r[2] + $r[4] / 2)
      return @{ ok = $true; name = $name; score = $score; x = [int]$r[1]; y = [int]$r[2]; w = [int]$r[3]; h = [int]$r[4]; cx = $cx; cy = $cy }
    }
    'thumb' {
      # 64x36 grayscale fingerprint: callers diff it into an 8x5 grid to tell
      # "page changed" from "a button just highlighted".
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect or attach first' }
      [void][Maa]::Screencap($script:Handle, $true)
      Start-Sleep -Milliseconds 50
      $png = [Maa]::Shot($script:Handle)
      if (-not $png) { return @{ ok = $false; error = 'no image' } }
      $src = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream (, $png)))
      if (-not $script:ShotW) { $script:ShotW = $src.Width; $script:ShotH = $src.Height }
      $tw = 64; $th = 36
      $small = New-Object System.Drawing.Bitmap $tw, $th
      $g = [System.Drawing.Graphics]::FromImage($small)
      $g.InterpolationMode = 'HighQualityBilinear'
      $g.DrawImage($src, 0, 0, $tw, $th)
      $g.Dispose()
      $bytes = New-Object byte[] ($tw * $th)
      for ($y = 0; $y -lt $th; $y++) {
        for ($x = 0; $x -lt $tw; $x++) {
          $c = $small.GetPixel($x, $y)
          $bytes[$y * $tw + $x] = [byte][math]::Round(($c.R + $c.G + $c.B) / 3.0)
        }
      }
      $small.Dispose(); $src.Dispose()
      $hex = -join ($bytes | ForEach-Object { $_.ToString('x2') })
      return @{ ok = $true; w = $tw; h = $th; gray = $hex }
    }
    'hash' {
      # cheap frame fingerprint: lets the caller tell whether a click changed anything
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect or attach first' }
      [void][Maa]::Screencap($script:Handle, $true)
      Start-Sleep -Milliseconds 120
      $png = [Maa]::Shot($script:Handle)
      if (-not $png) { return @{ ok = $false; error = 'no image' } }
      $md5 = [System.Security.Cryptography.MD5]::Create()
      $h = $md5.ComputeHash($png)
      $md5.Dispose()
      $hex = -join ($h | ForEach-Object { $_.ToString('x2') })
      if (-not $script:ShotW) {
        $bmp = [System.Drawing.Image]::FromStream((New-Object System.IO.MemoryStream (, $png)))
        $script:ShotW = $bmp.Width; $script:ShotH = $bmp.Height
        $bmp.Dispose()
      }
      return @{ ok = $true; hash = $hex; bytes = $png.Length }
    }
    'tap' {
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect or attach first' }
      if (-not $script:Addr) {
        # PC mode: real mouse click (AsstAsyncClick is broken in this build), foreground required
        Get-ShotSize
        $sw = $script:ShotW
        $sh = $script:ShotH
        if (-not $sw -or -not $sh) { throw 'cannot read the screenshot size yet' }
        if (-not $script:ClientW) { $cs = [Maa]::ClientSize($script:PcHwnd); $script:ClientW = $cs[0]; $script:ClientH = $cs[1] }
        $cx = [int][math]::Round(([double]$req.x) * $script:ClientW / $sw)
        $cy = [int][math]::Round(([double]$req.y) * $script:ClientH / $sh)
        [void][Maa]::SetForegroundWindowForClick($script:PcHwnd)
        $clicks = if ($req.clicks) { [int]$req.clicks } else { 1 }
        [Maa]::RealClick($cx, $cy, $clicks)
        return @{ ok = $true; x = $cx; y = $cy; fromX = $req.x; fromY = $req.y; via = 'realmouse'; clicks = $clicks }
      }
      $p = Convert-ToDevice $req.x $req.y
      [void](Invoke-Adb @('shell', 'input', 'tap', "$($p.x)", "$($p.y)"))
      return @{ ok = $true; x = $p.x; y = $p.y; fromX = $req.x; fromY = $req.y; via = 'adb' }
    }
    'swipe' {
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect or attach first' }
      if (-not $script:Addr) {
        # PC mode: real mouse drag (foreground required)
        Get-ShotSize
        $sw = $script:ShotW; $sh = $script:ShotH
        if (-not $script:ClientW) { $cs = [Maa]::ClientSize($script:PcHwnd); $script:ClientW = $cs[0]; $script:ClientH = $cs[1] }
        $ax = [int][math]::Round(([double]$req.x1) * $script:ClientW / $sw)
        $ay = [int][math]::Round(([double]$req.y1) * $script:ClientH / $sh)
        $bx = [int][math]::Round(([double]$req.x2) * $script:ClientW / $sw)
        $by = [int][math]::Round(([double]$req.y2) * $script:ClientH / $sh)
        $ms = if ($req.ms) { [int]$req.ms } else { 600 }
        $hold = if ($null -ne $req.holdMs) { [int]$req.holdMs } else { 120 }
        $drop = if ($null -ne $req.dropMs) { [int]$req.dropMs } else { 400 }
        $steps = [math]::Max(6, [math]::Min(80, [int]($ms / 16)))
        $stepMs = [math]::Max(4, [int]($ms / $steps))
        [void][Maa]::SetForegroundWindowForClick($script:PcHwnd)
        [Maa]::RealDrag($ax, $ay, $bx, $by, $hold, $steps, $stepMs, $drop)
        return @{ ok = $true; x1 = $ax; y1 = $ay; x2 = $bx; y2 = $by; ms = $ms; holdMs = $hold; dropMs = $drop; steps = $steps; stepMs = $stepMs; via = 'realmouse' }
      }
      $a = Convert-ToDevice $req.x1 $req.y1
      $b = Convert-ToDevice $req.x2 $req.y2
      $ms = if ($req.ms) { [int]$req.ms } else { 300 }
      [void](Invoke-Adb @('shell', 'input', 'swipe', "$($a.x)", "$($a.y)", "$($b.x)", "$($b.y)", "$ms"))
      return @{ ok = $true; x1 = $a.x; y1 = $a.y; x2 = $b.x; y2 = $b.y; ms = $ms; via = 'adb' }
    }
    'key' {
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect first' }
      $code = if ($null -ne $req.code) { [int]$req.code } else { 4 }
      [void](Invoke-Adb @('shell', 'input', 'keyevent', "$code"))
      return @{ ok = $true; code = $code }
    }
    'append' {
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect first' }
      $type = [string]$req.type
      $params = if ($req.params) { [string]$req.params } else { '{}' }
      $id = [Maa]::Append($script:Handle, $type, $params)
      return @{ ok = ($id -ge 0); taskId = $id; type = $type }
    }
    'start' {
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect first' }
      return @{ ok = [Maa]::Start($script:Handle) }
    }
    'stop' {
      if ($script:Handle -eq [IntPtr]::Zero) { throw 'connect first' }
      return @{ ok = [Maa]::Stop($script:Handle) }
    }
    'running' { return @{ ok = $true; running = [Maa]::Running($script:Handle) } }
    'drain' {
      $lines = [Maa]::Drain()
      return @{ ok = $true; lines = @($lines); count = $lines.Count }
    }
    'destroy' {
      [Maa]::Destroy($script:Handle)
      $script:Handle = [IntPtr]::Zero
      return @{ ok = $true }
    }
    default { throw "unknown op: $op" }
  }
}

while ($null -ne ($line = [Console]::In.ReadLine())) {
  if (-not $line.Trim()) { continue }
  $req = $null
  $resp = $null
  try {
    $req = $line | ConvertFrom-Json
    $resp = Handle-Op $req
    if ($resp -is [array]) {
      $clean = @($resp | Where-Object { $_ -is [hashtable] })
      if ($clean.Count -gt 0) { $resp = $clean[-1] }
    }
  } catch {
    $resp = @{ ok = $false; error = $_.Exception.Message }
  }
  if ($null -ne $req -and $null -ne $req.id) { $resp['id'] = $req.id }
  Write-Line $resp
}
