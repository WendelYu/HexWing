import { type ChildProcess, execFile, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GamePhase, OcrEnvStatus } from '../shared/types.js';
import type { OcrTextLine } from '../server/augmentMatcher.js';
import { diagLogger } from '../server/logger.js';

const execFileAsync = promisify(execFile);

export const ZH_OCR_INSTALL_COMMAND =
  'Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"';

export interface OcrScanResult {
  lines: OcrTextLine[];
  passUsed: 'title-band' | 'slot-crops' | 'combined' | 'none';
  windowSource: 'game-window' | 'primary-screen' | 'none';
  windowRect?: { x: number; y: number; w: number; h: number };
  meanLuma?: number;
}

export function resolveWindowsPowerShell5(): string {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/**
 * Writes a PowerShell 5.1 script to a deterministic UTF-8-BOM temp file so we
 * NEVER hit Windows CreateProcessW's 32,767-character -EncodedCommand limit.
 */
export function writeTempPowerShellScript(prefix: string, content: string): string {
  const hash = createHash('sha256').update(content).digest('hex').slice(0, 12);
  const filePath = path.join(os.tmpdir(), `hexwing-${prefix}-${hash}.ps1`);
  writeFileSync(filePath, `\uFEFF${content}`, 'utf8');
  return filePath;
}

const WINRT_PREAMBLE = String.raw`
[Console]::InputEncoding = [System.Text.Encoding]::UTF8
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and
  $_.IsGenericMethodDefinition -and
  $_.GetParameters().Count -eq 1 -and
  $_.GetParameters()[0].ParameterType.Name -eq ('IAsyncOperation' + [char]96 + '1')
}) | Select-Object -First 1

function Await-WinRT {
  param([object]$AsyncOp, [Type]$ResultType)
  $netTask = $asTaskGeneric.MakeGenericMethod($ResultType).Invoke($null, @($AsyncOp))
  $netTask.Wait(-1) | Out-Null
  return $netTask.Result
}

function Resolve-HexWingOcrEngine {
  $avail = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
  $tags = @()
  foreach ($l in $avail) {
    if ($l -and $l.LanguageTag) {
      $tags += $l.LanguageTag
    }
  }

  $picked = $null
  foreach ($pat in @('zh-Hans-CN', 'zh-Hans*', 'zh-CN*', 'zh*')) {
    $picked = $avail | Where-Object { $_.LanguageTag -like $pat } | Select-Object -First 1
    if ($picked) { break }
  }

  $engine = $null
  $selectedTag = ''
  if ($picked) {
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($picked)
    if ($engine) {
      $selectedTag = $picked.LanguageTag
    }
  }

  if ($null -eq $engine) {
    $profEngine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
    if ($profEngine -and $profEngine.RecognizerLanguage -and ($profEngine.RecognizerLanguage.LanguageTag -like 'zh*')) {
      $engine = $profEngine
      $selectedTag = $profEngine.RecognizerLanguage.LanguageTag
    }
  }

  $maxDim = 2600
  try {
    $d = [int][Windows.Media.Ocr.OcrEngine]::MaxImageDimension
    if ($d -ge 1000) { $maxDim = $d }
  } catch {}

  return [PSCustomObject]@{
    engine = $engine
    selectedTag = $selectedTag
    availableTags = $tags
    maxDim = $maxDim
  }
}
`;

const SCREEN_HELPER_BLOCK = String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Threading;

public static class HexWingScreenHelper {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT {
    public int Left;
    public int Top;
    public int Right;
    public int Bottom;
  }

  [StructLayout(LayoutKind.Sequential)]
  public struct POINT {
    public int X;
    public int Y;
  }

  [DllImport("shcore.dll")]
  private static extern int SetProcessDpiAwareness(int awareness);

  [DllImport("user32.dll")]
  private static extern bool SetProcessDPIAware();

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern IntPtr FindWindowW(string lpClassName, string lpWindowName);

  [DllImport("user32.dll")]
  private static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  [DllImport("user32.dll")]
  private static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll")]
  private static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  private static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  private static extern int GetWindowTextW(IntPtr hWnd, System.Text.StringBuilder lpString, int nMaxCount);

  [DllImport("user32.dll")]
  private static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);

  private static IntPtr lastGameHwnd = IntPtr.Zero;

  public static void EnableDpiAwareness() {
    try {
      SetProcessDpiAwareness(2);
    } catch {
      try { SetProcessDPIAware(); } catch {}
    }
  }

  private static bool TryExtractClientRect(IntPtr hwnd, out int x, out int y, out int w, out int h) {
    x = y = w = h = 0;
    if (hwnd == IntPtr.Zero) return false;
    if (IsIconic(hwnd) || !IsWindowVisible(hwnd)) return false;
    RECT rc;
    if (!GetClientRect(hwnd, out rc)) return false;
    int cw = rc.Right - rc.Left;
    int ch = rc.Bottom - rc.Top;
    if (cw < 320 || ch < 200) return false;
    POINT pt = new POINT { X = 0, Y = 0 };
    ClientToScreen(hwnd, ref pt);
    x = pt.X;
    y = pt.Y;
    w = cw;
    h = ch;
    return true;
  }

  private static bool IsGameStrictlyForeground(IntPtr gameHwnd) {
    try {
      IntPtr fg = GetForegroundWindow();
      if (fg == IntPtr.Zero) return false;
      if (fg == gameHwnd) return true;
      uint pid = 0;
      GetWindowThreadProcessId(fg, out pid);
      if (pid > 0) {
        Process p = Process.GetProcessById((int)pid);
        if (p != null && p.ProcessName != null) {
          if (string.Equals(p.ProcessName, "League of Legends", StringComparison.OrdinalIgnoreCase)) return true;
        }
      }
    } catch {}
    return false;
  }

  private static bool IsBandOccludedByHexWingWindow(IntPtr gameHwnd, int bandX, int bandY, int bandW, int bandH) {
    try {
      IntPtr cur = gameHwnd;
      int bx1 = bandX + bandW;
      int by1 = bandY + bandH;
      for (int step = 0; step < 64 && cur != IntPtr.Zero; step++) {
        cur = GetWindow(cur, 3); // GW_HWNDPREV: windows above gameHwnd in Z-order
        if (cur == IntPtr.Zero || !IsWindowVisible(cur) || IsIconic(cur)) continue;
        System.Text.StringBuilder sb = new System.Text.StringBuilder(256);
        int len = GetWindowTextW(cur, sb, sb.Capacity);
        if (len <= 0) continue;
        string title = sb.ToString();
        if (string.Equals(title, "HexWing HUD", StringComparison.OrdinalIgnoreCase)) continue;
        if (string.Equals(title, "HexWing Card Badges", StringComparison.OrdinalIgnoreCase)) continue;
        if (title.IndexOf("HexWing", StringComparison.OrdinalIgnoreCase) >= 0) {
          RECT rc;
          if (!GetWindowRect(cur, out rc)) continue;
          if (rc.Right > bandX && rc.Left < bx1 && rc.Bottom > bandY && rc.Top < by1) {
            return true;
          }
        }
      }
    } catch {}
    return false;
  }

  public static bool IsCaptureClean(int bandX, int bandY, int bandW, int bandH) {
    if (lastGameHwnd == IntPtr.Zero) return false;
    if (!IsGameStrictlyForeground(lastGameHwnd)) return false;
    if (IsBandOccludedByHexWingWindow(lastGameHwnd, bandX, bandY, bandW, bandH)) return false;
    return true;
  }

  public static bool FindGameWindowRect(bool requireForeground, out int x, out int y, out int w, out int h) {
    x = y = w = h = 0;
    IntPtr foundHwnd = IntPtr.Zero;
    IntPtr hwnd = FindWindowW("RiotWindowClass", null);
    if (hwnd != IntPtr.Zero && TryExtractClientRect(hwnd, out x, out y, out w, out h)) {
      foundHwnd = hwnd;
    } else {
      hwnd = FindWindowW(null, "League of Legends (TM) Client");
      if (hwnd != IntPtr.Zero && TryExtractClientRect(hwnd, out x, out y, out w, out h)) {
        foundHwnd = hwnd;
      } else {
        try {
          IntPtr fg = GetForegroundWindow();
          if (fg != IntPtr.Zero) {
            uint pid = 0;
            GetWindowThreadProcessId(fg, out pid);
            if (pid > 0) {
              Process p = Process.GetProcessById((int)pid);
              if (p != null && p.ProcessName != null &&
                  string.Equals(p.ProcessName, "League of Legends", StringComparison.OrdinalIgnoreCase) &&
                  TryExtractClientRect(fg, out x, out y, out w, out h)) {
                foundHwnd = fg;
              }
            }
          }
        } catch {}
      }
    }
    if (foundHwnd == IntPtr.Zero) {
      lastGameHwnd = IntPtr.Zero;
      return false;
    }
    lastGameHwnd = foundHwnd;
    if (requireForeground && !IsGameStrictlyForeground(foundHwnd)) {
      x = y = w = h = 0;
      return false;
    }
    return true;
  }

  public static bool MaskOverlayWindow(Bitmap bandBmp, int bandX, int bandY) {
    try {
      bool masked = false;
      string[] titles = new string[] { "HexWing HUD", "HexWing Card Badges" };
      foreach (string title in titles) {
        IntPtr ov = FindWindowW(null, title);
        if (ov == IntPtr.Zero || !IsWindowVisible(ov) || IsIconic(ov)) continue;
        RECT rc;
        if (!GetWindowRect(ov, out rc)) continue;
        int ix0 = Math.Max(bandX, rc.Left - 4);
        int iy0 = Math.Max(bandY, rc.Top - 4);
        int ix1 = Math.Min(bandX + bandBmp.Width, rc.Right + 4);
        int iy1 = Math.Min(bandY + bandBmp.Height, rc.Bottom + 4);
        if (ix1 <= ix0 || iy1 <= iy0) continue;
        using (Graphics g = Graphics.FromImage(bandBmp)) {
          g.FillRectangle(Brushes.Black, new Rectangle(ix0 - bandX, iy0 - bandY, ix1 - ix0, iy1 - iy0));
        }
        masked = true;
      }
      return masked;
    } catch {
      return false;
    }
  }

  // Computes Hexsight-style quantized title-band signature + AramHex-style bright-text-on-dark-card evidence + meanLuma across 3-card and 4-card layouts.
  private static int CountActiveColumns(byte[] raw, int w, int h, int stride, int gameH, double[] centerOffsetsH) {
    double bandCenterX = w / 2.0;
    double colHalfW = Math.Max(12.0, gameH * 0.115);
    int colsMatched = 0;
    for (int s = 0; s < centerOffsetsH.Length; s++) {
      double colCenter = bandCenterX + centerOffsetsH[s] * gameH;
      double xStart = Math.Max(0.0, colCenter - colHalfW);
      double xEnd = Math.Min(w - 1.0, colCenter + colHalfW);
      if (xEnd - xStart < 8.0) continue;
      int litCount = 0;
      int darkCount = 0;
      int total = 0;
      for (int r = 0; r < 12; r++) {
        double ry = 0.16 + (r / 11.0) * 0.68;
        int py = Math.Min(h - 1, Math.Max(0, (int)(ry * h)));
        int rowOff = py * stride;
        for (int c = 0; c < 36; c++) {
          double fx = xStart + (c / 35.0) * (xEnd - xStart);
          int px = Math.Min(w - 1, Math.Max(0, (int)Math.Round(fx)));
          int idx = rowOff + px * 3;
          int b = raw[idx];
          int g = raw[idx + 1];
          int red = raw[idx + 2];
          int minC = Math.Min(red, Math.Min(g, b));
          int maxC = Math.Max(red, Math.Max(g, b));
          int luma = (red * 77 + g * 150 + b * 29) >> 8;
          total++;
          if (minC >= 145 || luma >= 175) litCount++;
          if (maxC <= 85) darkCount++;
        }
      }
      if (litCount >= 5 && total > 0 && ((double)darkCount / total) >= 0.25) {
        colsMatched++;
      }
    }
    return colsMatched;
  }

  public static void AnalyzeTitleBand(Bitmap bandBmp, int gameH, out ulong bandHash, out int activeCols, out int meanLuma, out int activeCols3, out int activeCols4) {
    int w = bandBmp.Width;
    int h = bandBmp.Height;
    Rectangle rect = new Rectangle(0, 0, w, h);
    BitmapData data = bandBmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    int stride = Math.Abs(data.Stride);
    byte[] raw = new byte[stride * h];
    Marshal.Copy(data.Scan0, raw, 0, raw.Length);
    bandBmp.UnlockBits(data);

    const int sigCols = 64;
    const int sigRows = 16;
    ulong hash = 14695981039346656037UL;
    long lumaTotal = 0;
    long lumaSamples = 0;
    for (int gy = 0; gy < sigRows; gy++) {
      int y0 = (h * gy) / sigRows;
      int y1 = Math.Max(y0 + 1, (h * (gy + 1)) / sigRows);
      for (int gx = 0; gx < sigCols; gx++) {
        int x0 = (w * gx) / sigCols;
        int x1 = Math.Max(x0 + 1, (w * (gx + 1)) / sigCols);
        int sum = 0;
        int n = 0;
        for (int py = y0; py < y1; py += 2) {
          int rowOff = py * stride;
          for (int px = x0; px < x1; px += 2) {
            int idx = rowOff + px * 3;
            sum += raw[idx] + raw[idx + 1] + raw[idx + 2];
            n += 3;
          }
        }
        int mean = n > 0 ? (sum / n) : 0;
        lumaTotal += mean;
        lumaSamples++;
        hash ^= (ulong)(mean >> 3);
        hash *= 1099511628211UL;
      }
    }
    bandHash = hash;
    meanLuma = lumaSamples > 0 ? (int)(lumaTotal / lumaSamples) : 0;

    activeCols3 = CountActiveColumns(raw, w, h, stride, gameH, new double[] { -0.342, 0.0, 0.342 });
    activeCols4 = CountActiveColumns(raw, w, h, stride, gameH, new double[] { -0.513, -0.171, 0.171, 0.513 });
    activeCols = Math.Max(activeCols3, activeCols4);
  }

  public static Bitmap ResizeCrop(Bitmap src, int sx, int sy, int sw, int sh, int targetW, int targetH) {
    sx = Math.Max(0, Math.Min(src.Width - 1, sx));
    sy = Math.Max(0, Math.Min(src.Height - 1, sy));
    sw = Math.Max(1, Math.Min(src.Width - sx, sw));
    sh = Math.Max(1, Math.Min(src.Height - sy, sh));
    Bitmap dst = new Bitmap(targetW, targetH, PixelFormat.Format24bppRgb);
    using (Graphics g = Graphics.FromImage(dst)) {
      g.InterpolationMode = InterpolationMode.HighQualityBicubic;
      g.SmoothingMode = SmoothingMode.HighQuality;
      g.PixelOffsetMode = PixelOffsetMode.HighQuality;
      g.DrawImage(src, new Rectangle(0, 0, targetW, targetH), new Rectangle(sx, sy, sw, sh), GraphicsUnit.Pixel);
    }
    return dst;
  }

  public static Bitmap CreateHighContrastInverted(Bitmap src) {
    int w = src.Width;
    int h = src.Height;
    Rectangle rect = new Rectangle(0, 0, w, h);
    BitmapData srcData = src.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    int stride = Math.Abs(srcData.Stride);
    byte[] raw = new byte[stride * h];
    Marshal.Copy(srcData.Scan0, raw, 0, raw.Length);
    src.UnlockBits(srcData);

    Bitmap dst = new Bitmap(w, h, PixelFormat.Format24bppRgb);
    BitmapData dstData = dst.LockBits(rect, ImageLockMode.WriteOnly, PixelFormat.Format24bppRgb);
    int dstStride = Math.Abs(dstData.Stride);
    byte[] outBuf = new byte[dstStride * h];

    for (int py = 0; py < h; py++) {
      int sRow = py * stride;
      int dRow = py * dstStride;
      for (int px = 0; px < w; px++) {
        int sIdx = sRow + px * 3;
        int dIdx = dRow + px * 3;
        int b = raw[sIdx];
        int g = raw[sIdx + 1];
        int red = raw[sIdx + 2];
        int luma = (red * 77 + g * 150 + b * 29) >> 8;
        int v;
        if (luma <= 75) {
          v = 255;
        } else if (luma >= 195) {
          v = 0;
        } else {
          v = 255 - ((luma - 75) * 255 / 120);
        }
        byte bv = (byte)v;
        outBuf[dIdx] = bv;
        outBuf[dIdx + 1] = bv;
        outBuf[dIdx + 2] = bv;
      }
    }

    Marshal.Copy(outBuf, 0, dstData.Scan0, outBuf.Length);
    dst.UnlockBits(dstData);
    return dst;
  }
}

public static class HexWingStdinQueue {
  private static readonly ConcurrentQueue<string> _queue = new ConcurrentQueue<string>();
  private static readonly AutoResetEvent _signal = new AutoResetEvent(false);
  private static volatile bool _eof = false;
  private static int _started = 0;

  public static void Start() {
    if (Interlocked.CompareExchange(ref _started, 1, 0) != 0) return;
    Thread t = new Thread(() => {
      try {
        while (true) {
          string line = Console.In.ReadLine();
          if (line == null) break;
          _queue.Enqueue(line);
          _signal.Set();
        }
      } catch {
      } finally {
        _eof = true;
        _signal.Set();
      }
    });
    t.IsBackground = true;
    t.Name = "HexWingStdinReader";
    t.Start();
  }

  public static bool IsEof {
    get { return _eof && _queue.IsEmpty; }
  }

  public static bool TryDequeue(out string line) {
    return _queue.TryDequeue(out line);
  }

  public static bool WaitForCommand(int timeoutMs) {
    if (!_queue.IsEmpty || _eof) return true;
    return _signal.WaitOne(timeoutMs);
  }
}
'@

[HexWingScreenHelper]::EnableDpiAwareness()

function Get-HexWingTargetWindow {
  param(
    [bool]$AllowPrimaryFallback,
    [bool]$RequireForeground = $false
  )
  [int]$gx = 0; [int]$gy = 0; [int]$gw = 0; [int]$gh = 0
  if ([HexWingScreenHelper]::FindGameWindowRect($RequireForeground, [ref]$gx, [ref]$gy, [ref]$gw, [ref]$gh)) {
    return [PSCustomObject]@{ found = $true; source = 'game-window'; x = $gx; y = $gy; w = $gw; h = $gh }
  }
  if ($AllowPrimaryFallback) {
    $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
    return [PSCustomObject]@{
      found = $true
      source = 'primary-screen'
      x = [int]$bounds.X
      y = [int]$bounds.Y
      w = [int]$bounds.Width
      h = [int]$bounds.Height
    }
  }
  return [PSCustomObject]@{ found = $false; source = 'none'; x = 0; y = 0; w = 0; h = 0 }
}

function Get-HexWingTitleBandGeometry {
  param([object]$Win)
  $gw = [int]$Win.w
  $gh = [int]$Win.h
  $gx = [int]$Win.x
  $gy = [int]$Win.y
  $refW = [Math]::Min($gw, [int][Math]::Round($gh * 16.0 / 9.0))
  $originX = $gx + [int](($gw - $refW) / 2)
  $centerX = [double]$gx + ([double]$gw / 2.0)
  $halfSpan = [Math]::Round([double]$gh * 0.715)
  # Tightened title band y = 37.0%..48.5%, x = centerX +- 0.715*H (covers 3-card and 4-card layouts on 16:9 + 16:10, cuts off descriptions)
  $bxLeft = [Math]::Max($gx, [int][Math]::Round($centerX - $halfSpan))
  $bxRight = [Math]::Min($gx + $gw, [int][Math]::Round($centerX + $halfSpan))
  $bx = $bxLeft
  $by = $gy + [int][Math]::Round($gh * 0.370)
  $bw = [Math]::Max(240, $bxRight - $bxLeft)
  $bh = [Math]::Max(64, [int][Math]::Round($gh * 0.115))
  return [PSCustomObject]@{
    originX = $originX; refW = $refW; gx = $gx; gw = $gw; gh = $gh; gy = $gy;
    bx = $bx; by = $by; bw = $bw; bh = $bh
  }
}

function Invoke-WinRtOcrOnBitmap {
  param(
    [object]$Engine,
    [System.Drawing.Bitmap]$Bitmap
  )
  $mem = New-Object System.IO.MemoryStream
  $ras = $null
  $writer = $null
  $softBmp = $null
  try {
    $Bitmap.Save($mem, [System.Drawing.Imaging.ImageFormat]::Bmp)
    $bytes = $mem.ToArray()

    $ras = [Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
    $writer = [Windows.Storage.Streams.DataWriter]::new($ras)
    $writer.WriteBytes($bytes)
    $null = Await-WinRT ($writer.StoreAsync()) ([System.UInt32])
    $null = $writer.DetachStream()
    $writer.Dispose()
    $writer = $null
    $ras.Seek(0)

    $decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $softBmp = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $ocrResult = Await-WinRT ($Engine.RecognizeAsync($softBmp)) ([Windows.Media.Ocr.OcrResult])

    $out = @()
    $bwD = [double]$Bitmap.Width
    $bhD = [double]$Bitmap.Height
    foreach ($line in $ocrResult.Lines) {
      if (-not $line -or $line.Words.Count -eq 0) { continue }
      $minX = [double]::MaxValue
      $maxX = 0.0
      $minY = [double]::MaxValue
      $maxY = 0.0
      foreach ($word in $line.Words) {
        $rect = $word.BoundingRect
        if ($rect.X -lt $minX) { $minX = $rect.X }
        if (($rect.X + $rect.Width) -gt $maxX) { $maxX = $rect.X + $rect.Width }
        if ($rect.Y -lt $minY) { $minY = $rect.Y }
        if (($rect.Y + $rect.Height) -gt $maxY) { $maxY = $rect.Y + $rect.Height }
      }
      $out += [PSCustomObject]@{
        text = $line.Text
        fx = ($minX + $maxX) / (2.0 * $bwD)
        fy = ($minY + $maxY) / (2.0 * $bhD)
      }
    }
    return ,$out
  } finally {
    if ($softBmp -is [System.IDisposable]) { $softBmp.Dispose() }
    if ($writer) { $writer.Dispose() }
    if ($ras) { $ras.Dispose() }
    $mem.Dispose()
  }
}

function Invoke-HexWingDualPassOcr {
  param(
    [object]$Engine,
    [int]$MaxDim,
    [System.Drawing.Bitmap]$BandBmp,
    [object]$Geom,
    [bool]$ForceSlotPass,
    [int]$ActiveCols3 = 0,
    [int]$ActiveCols4 = 0
  )
  $allLines = @()
  $passUsed = 'title-band'

  # Pass 1: Hexsight Title Band upscaled to >= 360px height (never downscale below 1.0 unless MaxDim requires)
  $scale = 360.0 / [double]$BandBmp.Height
  if ($scale -lt 1.0) { $scale = 1.0 }
  if ($scale -gt 2.0) { $scale = 2.0 }
  $maxScaleW = ([double]$MaxDim - 16.0) / [double]$BandBmp.Width
  if ($scale -gt $maxScaleW) { $scale = $maxScaleW }
  $tw = [Math]::Max(64, [int][Math]::Round($BandBmp.Width * $scale))
  $th = [Math]::Max(48, [int][Math]::Round($BandBmp.Height * $scale))

  $scaledBand = [HexWingScreenHelper]::ResizeCrop($BandBmp, 0, 0, $BandBmp.Width, $BandBmp.Height, $tw, $th)
  $centerX = [double]$Geom.gx + ([double]$Geom.gw / 2.0)
  $bandLines = @()
  try {
    $rawBand = Invoke-WinRtOcrOnBitmap -Engine $Engine -Bitmap $scaledBand
    foreach ($ln in $rawBand) {
      if (-not $ln -or -not $ln.text) { continue }
      $absCx = [double]$Geom.bx + ([double]$ln.fx * [double]$Geom.bw)
      $normCx = ($absCx - [double]$Geom.gx) / [double][Math]::Max(1, $Geom.gw)
      $dxH = ($absCx - $centerX) / [double][Math]::Max(1, $Geom.gh)
      $bandLines += [PSCustomObject]@{
        text = $ln.text
        cx = [Math]::Round($normCx, 4)
        cy = [Math]::Round([double]$ln.fy, 4)
        dxH = [Math]::Round($dxH, 4)
      }
    }
  } finally {
    $scaledBand.Dispose()
  }

  $allLines += $bandLines

  $hasCjk = $false
  foreach ($ln in $bandLines) {
    if ($ln.text -match '\p{IsCJKUnifiedIdeographs}') { $hasCjk = $true; break }
  }

  # Pass 2: Individual card title crops for 3-card and/or 4-card layouts (title-only + high-contrast inverted fallback)
  if ($ForceSlotPass -or $hasCjk) {
    $passUsed = if ($bandLines.Count -gt 0) { 'combined' } else { 'slot-crops' }
    $centers3 = @(-0.342, 0.0, 0.342)
    $centers4 = @(-0.513, -0.171, 0.171, 0.513)
    $hits3Map = @{}
    $hits4Map = @{}
    $outerWingCjk = $false
    $centerCardCjk = $false

    foreach ($ln in $bandLines) {
      if (-not ($ln.text -match '\p{IsCJKUnifiedIdeographs}')) { continue }
      $d = [double]$ln.dxH
      if ([Math]::Abs($d) -ge 0.43) { $outerWingCjk = $true }
      if ([Math]::Abs($d) -le 0.085) { $centerCardCjk = $true }
      for ($i = 0; $i -lt 3; $i++) {
        if ([Math]::Abs($d - $centers3[$i]) -le 0.115) { $hits3Map[$i] = $true }
      }
      for ($i = 0; $i -lt 4; $i++) {
        if ([Math]::Abs($d - $centers4[$i]) -le 0.115) { $hits4Map[$i] = $true }
      }
    }

    $bandHits3 = $hits3Map.Count
    $bandHits4 = $hits4Map.Count

    $prefer4 = ($bandHits4 -ge 3) -or ($outerWingCjk -and -not $centerCardCjk) -or ($ActiveCols4 -ge 3 -and $ActiveCols4 -gt $ActiveCols3)
    $prefer3 = ($bandHits3 -ge 2 -and $centerCardCjk -and -not $outerWingCjk) -or ($ActiveCols3 -ge 3 -and $ActiveCols3 -ge $ActiveCols4 -and -not $outerWingCjk)
    $has3Evidence = ($bandHits3 -ge 2) -or ($ActiveCols3 -ge 2)

    if ($prefer4 -and -not $prefer3) {
      # Even when 4-card looks plausible, if 2+ 3-card columns are active (e.g. left+right hit while center missed Pass 1),
      # also crop 3-card slots so the center card (dxH = 0) is NEVER skipped.
      $layoutsToRun = if ($has3Evidence) { @(4, 3) } else { @(4) }
    } elseif ($prefer3 -and -not $prefer4) {
      $layoutsToRun = @(3)
    } elseif ($ForceSlotPass -and ($ActiveCols4 -ge 2 -or $bandHits4 -ge 2 -or $outerWingCjk)) {
      $layoutsToRun = @(4, 3)
    } elseif ($ActiveCols4 -gt $ActiveCols3 -or $bandHits4 -gt $bandHits3 -or $outerWingCjk) {
      $layoutsToRun = if ($has3Evidence) { @(4, 3) } else { @(4) }
    } else {
      $layoutsToRun = @(3)
    }

    $slotWidth = [int][Math]::Round($Geom.gh * 0.305)
    $slotSpacing = [double]$Geom.gh * 0.342
    $slotTopAbs = [int]$Geom.gy + [int][Math]::Round($Geom.gh * 0.375)
    $slotH = [Math]::Max(36, [int][Math]::Round($Geom.gh * 0.105))
    $relY = $slotTopAbs - [int]$Geom.by

    foreach ($layoutCount in $layoutsToRun) {
      $halfCount = ([double]$layoutCount - 1.0) / 2.0
      for ($slot = 0; $slot -lt $layoutCount; $slot++) {
        $offsetSlots = [double]$slot - $halfCount
        $slotCxAbs = $centerX + $offsetSlots * $slotSpacing
        $relX = [int][Math]::Round($slotCxAbs - ($slotWidth / 2.0) - [double]$Geom.bx)
        $cropX = [Math]::Max(0, [Math]::Min($BandBmp.Width - 1, $relX))
        $cropW = [Math]::Max(1, [Math]::Min($BandBmp.Width - $cropX, $slotWidth))
        $sScale = 200.0 / [double]$slotH
        if ($sScale -lt 1.0) { $sScale = 1.0 }
        if ($sScale -gt 2.0) { $sScale = 2.0 }
        $maxSlotScaleW = ([double]$MaxDim - 16.0) / [double]$cropW
        if ($sScale -gt $maxSlotScaleW) { $sScale = $maxSlotScaleW }
        $stw = [Math]::Max(64, [int][Math]::Round($cropW * $sScale))
        $sth = [Math]::Max(48, [int][Math]::Round($slotH * $sScale))
        $slotBmp = [HexWingScreenHelper]::ResizeCrop($BandBmp, $cropX, $relY, $cropW, $slotH, $stw, $sth)
        try {
          $slotRes = Invoke-WinRtOcrOnBitmap -Engine $Engine -Bitmap $slotBmp
          $titleCjkMatches = 0
          foreach ($ln in $slotRes) {
            if ($ln -and $ln.text -and ([double]$ln.fy -lt 0.50)) {
              $compact = [regex]::Replace([string]$ln.text, '\s+', '')
              if ($compact -match '^(伤害|功能|速度|综合|复原力|防御|控制|治疗|机动)+$') { continue }
              $titleCjkMatches += ([regex]::Matches($compact, '\p{IsCJKUnifiedIdeographs}')).Count
            }
          }
          $isCenterMissing = ($layoutCount -eq 3 -and $slot -eq 1 -and -not $centerCardCjk)
          if ($titleCjkMatches -lt 3 -or $isCenterMissing) {
            $invBmp = [HexWingScreenHelper]::CreateHighContrastInverted($slotBmp)
            try {
              $invRes = Invoke-WinRtOcrOnBitmap -Engine $Engine -Bitmap $invBmp
              if ($invRes -and $invRes.Count -gt 0) {
                $slotRes = @($slotRes) + @($invRes)
              }
            } finally {
              $invBmp.Dispose()
            }
            # Also scan a tight upper-title sub-crop (top 58% of slot) inverted to prevent lower tag/description or bright art interference.
            $upperH = [Math]::Max(24, [int][Math]::Round($slotH * 0.58))
            $upperBmp = [HexWingScreenHelper]::ResizeCrop($BandBmp, $cropX, $relY, $cropW, $upperH, $stw, [Math]::Max(48, [int][Math]::Round($upperH * $sScale)))
            try {
              $upperInv = [HexWingScreenHelper]::CreateHighContrastInverted($upperBmp)
              try {
                $upperRes = Invoke-WinRtOcrOnBitmap -Engine $Engine -Bitmap $upperInv
                foreach ($uln in $upperRes) {
                  if (-not $uln -or -not $uln.text) { continue }
                  $slotRes = @($slotRes) + @([PSCustomObject]@{
                    text = $uln.text
                    fx = $uln.fx
                    fy = [double]$uln.fy * 0.58
                  })
                }
              } finally {
                $upperInv.Dispose()
              }
            } finally {
              $upperBmp.Dispose()
            }
          }
          foreach ($ln in $slotRes) {
            if (-not $ln -or -not $ln.text) { continue }
            $lineAbsX = [double]$Geom.bx + [double]$cropX + ([double]$ln.fx * [double]$cropW)
            $lineNormCx = ($lineAbsX - [double]$Geom.gx) / [double][Math]::Max(1, $Geom.gw)
            $lineDxH = ($lineAbsX - $centerX) / [double][Math]::Max(1, $Geom.gh)
            $allLines += [PSCustomObject]@{
              text = $ln.text
              cx = [Math]::Round($lineNormCx, 4)
              cy = [Math]::Round(0.15 + ([double]$ln.fy * 0.65), 4)
              dxH = [Math]::Round($lineDxH, 4)
              slotHint = $slot
              layoutHint = $layoutCount
            }
          }
        } finally {
          $slotBmp.Dispose()
        }
      }
    }
  }

  return [PSCustomObject]@{
    passUsed = $passUsed
    lines = @($allLines)
  }
}
`;

export function buildCheckOcrScript(): string {
  return String.raw`
${WINRT_PREAMBLE}
$res = Resolve-HexWingOcrEngine
if ($null -eq $res.engine) {
  $payload = [PSCustomObject]@{
    ready = $false
    selectedLanguage = ''
    availableLanguages = @($res.availableTags)
    error = 'NO_ZH_OCR_PACK'
  }
} else {
  $payload = [PSCustomObject]@{
    ready = $true
    selectedLanguage = $res.selectedTag
    availableLanguages = @($res.availableTags)
    error = ''
  }
}
$payload | ConvertTo-Json -Compress
`;
}

export function buildSingleShotOcrScript(): string {
  return String.raw`
${WINRT_PREAMBLE}
$res = Resolve-HexWingOcrEngine
if ($null -eq $res.engine) {
  Write-Error 'NO_ZH_OCR_PACK'
  exit 2
}

${SCREEN_HELPER_BLOCK}

$win = Get-HexWingTargetWindow -AllowPrimaryFallback $true -RequireForeground $false
$geom = Get-HexWingTitleBandGeometry -Win $win
$bmp = New-Object System.Drawing.Bitmap($geom.bw, $geom.bh, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
try {
  $gfx.CopyFromScreen($geom.bx, $geom.by, 0, 0, $bmp.Size)
  $null = [HexWingScreenHelper]::MaskOverlayWindow($bmp, $geom.bx, $geom.by)
  [uint64]$bh = 0; [int]$ac = 0; [int]$ml = 0; [int]$ac3 = 0; [int]$ac4 = 0
  [HexWingScreenHelper]::AnalyzeTitleBand($bmp, $geom.gh, [ref]$bh, [ref]$ac, [ref]$ml, [ref]$ac3, [ref]$ac4)
  $ocr = Invoke-HexWingDualPassOcr -Engine $res.engine -MaxDim $res.maxDim -BandBmp $bmp -Geom $geom -ForceSlotPass $true -ActiveCols3 $ac3 -ActiveCols4 $ac4
  $out = [PSCustomObject]@{
    passUsed = $ocr.passUsed
    windowSource = $win.source
    windowRect = [PSCustomObject]@{ x = $win.x; y = $win.y; w = $win.w; h = $win.h }
    meanLuma = $ml
    lines = @($ocr.lines)
  }
  $out | ConvertTo-Json -Depth 5 -Compress
} finally {
  $gfx.Dispose()
  $bmp.Dispose()
}
`;
}

export function buildAutoOcrWorkerScript(): string {
  return String.raw`
[System.Diagnostics.Process]::GetCurrentProcess().PriorityClass = [System.Diagnostics.ProcessPriorityClass]::BelowNormal
${WINRT_PREAMBLE}

function Emit-WorkerJson {
  param([object]$Obj, [int]$Depth = 5)
  $json = $Obj | ConvertTo-Json -Depth $Depth -Compress
  [Console]::Out.WriteLine($json)
  [Console]::Out.Flush()
}

$res = Resolve-HexWingOcrEngine
if ($null -eq $res.engine) {
  Emit-WorkerJson -Obj ([PSCustomObject]@{ type = 'error'; error = 'NO_ZH_OCR_PACK' }) -Depth 2
  exit 2
}

${SCREEN_HELPER_BLOCK}

$engine = $res.engine
$maxDim = [int]$res.maxDim
$bmp = $null
$gfx = $null
$allocW = 0
$allocH = 0

$cardsShowing = $false
$lastOcrHash = [uint64]0
$hasLastOcrHash = $false
$ticksSameHash = 0
$idleTicksSinceOcr = 0
$windowMissingTicks = 0
$burstUntil = [DateTime]::UtcNow.AddSeconds(25)
$lastErrEmit = [DateTime]::MinValue
$lastHeartbeatAt = [DateTime]::MinValue
$lastWindowFound = $null
$ocrRuns = 0
$lastOcrLineCount = 0
$firstTick = $true

function Ensure-BandBitmap {
  param([int]$w, [int]$h)
  if ($script:bmp -and $script:allocW -eq $w -and $script:allocH -eq $h) {
    return
  }
  if ($script:gfx) { $script:gfx.Dispose(); $script:gfx = $null }
  if ($script:bmp) { $script:bmp.Dispose(); $script:bmp = $null }
  $script:bmp = New-Object System.Drawing.Bitmap($w, $h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $script:gfx = [System.Drawing.Graphics]::FromImage($script:bmp)
  $script:allocW = $w
  $script:allocH = $h
  $script:hasLastOcrHash = $false
}

Emit-WorkerJson -Obj ([PSCustomObject]@{ type = 'ready'; language = $res.selectedTag }) -Depth 2
[HexWingStdinQueue]::Start()

try {
  while ($true) {
    if ([HexWingStdinQueue]::IsEof) { break }
    if (-not $firstTick) {
      $nowWait = [DateTime]::UtcNow
      $inBurstWait = ($nowWait -lt $burstUntil)
      $sleepMs = if ($cardsShowing) { 550 } elseif ($inBurstWait) { 750 } else { 1150 }
      $null = [HexWingStdinQueue]::WaitForCommand($sleepMs)
    }
    $firstTick = $false

    $quit = $false
    $didManualScan = $false
    $cmd = ''
    while ([HexWingStdinQueue]::TryDequeue([ref]$cmd)) {
      $c = if ($null -ne $cmd) { $cmd.Trim() } else { '' }
      if (-not $c) { continue }
      if ($c -eq 'QUIT') {
        $quit = $true
        break
      }
      if ($c.StartsWith('LEVEL ')) {
        $burstUntil = [DateTime]::UtcNow.AddSeconds(45)
        $hasLastOcrHash = $false
        continue
      }
      if ($c -eq 'BURST') {
        $burstUntil = [DateTime]::UtcNow.AddSeconds(18)
        $hasLastOcrHash = $false
        continue
      }
      if ($c -eq 'CARDS 1') {
        $cardsShowing = $true
        continue
      }
      if ($c -eq 'CARDS 0') {
        $cardsShowing = $false
        continue
      }
      if ($c -eq 'SCAN') {
        $didManualScan = $true
        try {
          $win = Get-HexWingTargetWindow -AllowPrimaryFallback $true -RequireForeground $false
          $geom = Get-HexWingTitleBandGeometry -Win $win
          Ensure-BandBitmap -w $geom.bw -h $geom.bh
          $script:gfx.CopyFromScreen($geom.bx, $geom.by, 0, 0, $script:bmp.Size)
          $null = [HexWingScreenHelper]::MaskOverlayWindow($script:bmp, $geom.bx, $geom.by)
          [uint64]$bh = 0; [int]$ac = 0; [int]$ml = 0; [int]$ac3 = 0; [int]$ac4 = 0
          [HexWingScreenHelper]::AnalyzeTitleBand($script:bmp, $geom.gh, [ref]$bh, [ref]$ac, [ref]$ml, [ref]$ac3, [ref]$ac4)
          $ocr = Invoke-HexWingDualPassOcr -Engine $engine -MaxDim $maxDim -BandBmp $script:bmp -Geom $geom -ForceSlotPass $true -ActiveCols3 $ac3 -ActiveCols4 $ac4
          $ocrRuns++
          $lastOcrLineCount = @($ocr.lines).Count
          Emit-WorkerJson -Obj ([PSCustomObject]@{
            type = 'manual_ocr'
            passUsed = $ocr.passUsed
            windowSource = $win.source
            windowRect = [PSCustomObject]@{ x = $win.x; y = $win.y; w = $win.w; h = $win.h }
            meanLuma = $ml
            lines = @($ocr.lines)
          }) -Depth 5
        } catch {
          Emit-WorkerJson -Obj ([PSCustomObject]@{ type = 'manual_error'; error = $_.Exception.Message }) -Depth 3
        }
      }
    }

    if ($quit -or [HexWingStdinQueue]::IsEof) { break }
    if ($didManualScan) { continue }

    $now = [DateTime]::UtcNow
    $inBurst = ($now -lt $burstUntil)

    try {
      $win = Get-HexWingTargetWindow -AllowPrimaryFallback $false -RequireForeground $true
      if (-not $win.found) {
        if (($null -eq $lastWindowFound) -or ($lastWindowFound -eq $true) -or (([DateTime]::UtcNow - $lastHeartbeatAt).TotalSeconds -ge 12)) {
          $lastWindowFound = $false
          $lastHeartbeatAt = [DateTime]::UtcNow
          Emit-WorkerJson -Obj ([PSCustomObject]@{
            type = 'heartbeat'
            windowFound = $false
            inBurst = $inBurst
            cardsShowing = $cardsShowing
            ocrRuns = $ocrRuns
            lastLineCount = $lastOcrLineCount
          }) -Depth 3
        }
        if ($cardsShowing) {
          $windowMissingTicks++
          if ($windowMissingTicks -ge 2) {
            $cardsShowing = $false
            $windowMissingTicks = 0
            Emit-WorkerJson -Obj ([PSCustomObject]@{ type = 'closed' }) -Depth 2
          }
        }
        continue
      }
      $windowMissingTicks = 0

      $geom = Get-HexWingTitleBandGeometry -Win $win
      if (-not [HexWingScreenHelper]::IsCaptureClean($geom.bx, $geom.by, $geom.bw, $geom.bh)) {
        if ($cardsShowing) {
          $windowMissingTicks++
          if ($windowMissingTicks -ge 2) {
            $cardsShowing = $false
            $windowMissingTicks = 0
            Emit-WorkerJson -Obj ([PSCustomObject]@{ type = 'closed' }) -Depth 2
          }
        }
        continue
      }
      Ensure-BandBitmap -w $geom.bw -h $geom.bh
      $script:gfx.CopyFromScreen($geom.bx, $geom.by, 0, 0, $script:bmp.Size)
      if (-not [HexWingScreenHelper]::IsCaptureClean($geom.bx, $geom.by, $geom.bw, $geom.bh)) {
        if ($cardsShowing) {
          $windowMissingTicks++
          if ($windowMissingTicks -ge 2) {
            $cardsShowing = $false
            $windowMissingTicks = 0
            Emit-WorkerJson -Obj ([PSCustomObject]@{ type = 'closed' }) -Depth 2
          }
        }
        continue
      }
      $null = [HexWingScreenHelper]::MaskOverlayWindow($script:bmp, $geom.bx, $geom.by)

      [uint64]$bandHash = 0
      [int]$activeCols = 0
      [int]$meanLuma = 0
      [int]$activeCols3 = 0
      [int]$activeCols4 = 0
      [HexWingScreenHelper]::AnalyzeTitleBand($script:bmp, $geom.gh, [ref]$bandHash, [ref]$activeCols, [ref]$meanLuma, [ref]$activeCols3, [ref]$activeCols4)

      $hashUnchanged = $hasLastOcrHash -and ($bandHash -eq $lastOcrHash)
      if ($hashUnchanged) {
        $ticksSameHash++
      } else {
        $ticksSameHash = 0
      }

      $idleTicksSinceOcr++
      $shouldRunOcr = (-not $hashUnchanged -or $ticksSameHash -ge 12) -and ($cardsShowing -or $inBurst -or ($activeCols -ge 2) -or ($idleTicksSinceOcr -ge 2))

      if ($shouldRunOcr) {
        $lastOcrHash = $bandHash
        $hasLastOcrHash = $true
        $ticksSameHash = 0
        $idleTicksSinceOcr = 0

        $forceSlots = $cardsShowing -or $inBurst -or ($activeCols -ge 2)
        $ocr = Invoke-HexWingDualPassOcr -Engine $engine -MaxDim $maxDim -BandBmp $script:bmp -Geom $geom -ForceSlotPass $forceSlots -ActiveCols3 $activeCols3 -ActiveCols4 $activeCols4
        $ocrRuns++
        $lastOcrLineCount = @($ocr.lines).Count

        Emit-WorkerJson -Obj ([PSCustomObject]@{
          type = 'auto_ocr'
          passUsed = $ocr.passUsed
          windowSource = $win.source
          windowRect = [PSCustomObject]@{ x = $win.x; y = $win.y; w = $win.w; h = $win.h }
          meanLuma = $meanLuma
          lines = @($ocr.lines)
        }) -Depth 5
      }

      if (($null -eq $lastWindowFound) -or ($lastWindowFound -eq $false) -or (([DateTime]::UtcNow - $lastHeartbeatAt).TotalSeconds -ge 10)) {
        $lastWindowFound = $true
        $lastHeartbeatAt = [DateTime]::UtcNow
        Emit-WorkerJson -Obj ([PSCustomObject]@{
          type = 'heartbeat'
          windowFound = $true
          windowRect = [PSCustomObject]@{ x = $win.x; y = $win.y; w = $win.w; h = $win.h }
          meanLuma = $meanLuma
          activeCols = $activeCols
          activeCols3 = $activeCols3
          activeCols4 = $activeCols4
          inBurst = $inBurst
          cardsShowing = $cardsShowing
          ocrRuns = $ocrRuns
          lastLineCount = $lastOcrLineCount
        }) -Depth 3
      }
    } catch {
      if (([DateTime]::UtcNow - $lastErrEmit).TotalSeconds -ge 15) {
        $lastErrEmit = [DateTime]::UtcNow
        Emit-WorkerJson -Obj ([PSCustomObject]@{ type = 'probe_error'; error = $_.Exception.Message }) -Depth 2
      }
    }
  }
} finally {
  if ($script:gfx) { $script:gfx.Dispose() }
  if ($script:bmp) { $script:bmp.Dispose() }
}
`;
}

function formatMissingPackMessage(): string {
  return '系统缺少简体中文 OCR 语言组件。可点击弹窗内「一键管理员安装」，或以管理员 PowerShell 运行 Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"';
}

function normalizeOcrLines(raw: unknown): OcrTextLine[] {
  if (!raw) return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  const out: OcrTextLine[] = [];
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const text = typeof obj.text === 'string' ? obj.text.trim() : '';
    const cx = typeof obj.cx === 'number' && Number.isFinite(obj.cx) ? obj.cx : 0.5;
    if (!text) continue;
    const line: OcrTextLine = { text, cx };
    if (typeof obj.cy === 'number' && Number.isFinite(obj.cy)) {
      line.cy = obj.cy;
    }
    if (typeof obj.dxH === 'number' && Number.isFinite(obj.dxH)) {
      line.dxH = obj.dxH;
    }
    if (obj.slotHint === 0 || obj.slotHint === 1 || obj.slotHint === 2 || obj.slotHint === 3) {
      line.slotHint = obj.slotHint;
    }
    if (obj.layoutHint === 3 || obj.layoutHint === 4) {
      line.layoutHint = obj.layoutHint;
    }
    out.push(line);
  }
  return out;
}

export async function checkOcrEnvironment(): Promise<OcrEnvStatus> {
  if (process.platform !== 'win32') {
    return {
      ready: false,
      checking: false,
      installing: false,
      platform: process.platform,
      availableLanguages: [],
      error: '自动屏幕文字识别仅支持 Windows 游戏主机；当前系统请使用“模拟识别三选一”或在手机端浏览数据。',
      installCommand: ZH_OCR_INSTALL_COMMAND,
      workerState: 'stopped',
    };
  }

  const scriptPath = writeTempPowerShellScript('ocr-check', buildCheckOcrScript());
  try {
    const { stdout } = await execFileAsync(
      resolveWindowsPowerShell5(),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { timeout: 10000, maxBuffer: 512 * 1024, windowsHide: true },
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return {
        ready: false,
        checking: false,
        installing: false,
        platform: 'win32',
        availableLanguages: [],
        error: 'OCR 环境检测未返回有效信息',
        installCommand: ZH_OCR_INSTALL_COMMAND,
        workerState: 'stopped',
      };
    }
    const parsed = JSON.parse(trimmed) as {
      ready?: boolean;
      selectedLanguage?: string;
      availableLanguages?: string[];
      error?: string;
    };
    const ready = Boolean(parsed.ready);
    const out: OcrEnvStatus = {
      ready,
      checking: false,
      installing: false,
      platform: 'win32',
      selectedLanguage: parsed.selectedLanguage || undefined,
      availableLanguages: Array.isArray(parsed.availableLanguages) ? parsed.availableLanguages : [],
      error: ready
        ? undefined
        : parsed.error === 'NO_ZH_OCR_PACK'
          ? formatMissingPackMessage()
          : parsed.error || formatMissingPackMessage(),
      installCommand: ZH_OCR_INSTALL_COMMAND,
      workerState: 'stopped',
    };
    diagLogger.info('OCR', '系统中文 OCR 环境检测完成', {
      ready: out.ready,
      selectedLanguage: out.selectedLanguage,
      availableLanguages: out.availableLanguages,
      error: out.error,
    });
    return out;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    diagLogger.error('OCR', '检测中文 OCR 环境异常', { error: msg });
    return {
      ready: false,
      checking: false,
      installing: false,
      platform: 'win32',
      availableLanguages: [],
      error: `检测 OCR 组件失败: ${msg}`,
      installCommand: ZH_OCR_INSTALL_COMMAND,
      workerState: 'stopped',
    };
  }
}

export async function launchAdminOcrInstall(): Promise<{ started: boolean; message: string }> {
  if (process.platform !== 'win32') {
    return {
      started: false,
      message: '当前非 Windows 系统，无需安装 Windows 中文 OCR 组件。',
    };
  }

  const psInner = [
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    'Write-Host "=== HexWing 中文 OCR 语言包安装程序 ===" -ForegroundColor Cyan',
    'Write-Host "正在下载并安装 Language.OCR~~~zh-CN~0.0.1.0，可能需要 1~3 分钟，请勿关闭窗口..." -ForegroundColor Yellow',
    'try {',
    '  $res = Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0" -ErrorAction Stop',
    '  Write-Host "安装成功！请返回 HexWing 点击「重新检测 OCR 状态」。" -ForegroundColor Green',
    '  if ($res.RestartNeeded) { Write-Host "提示：部分系统组件变更可能需要重启生效。" -ForegroundColor Yellow }',
    '} catch {',
    '  Write-Host ("安装失败: " + $_.Exception.Message) -ForegroundColor Red',
    '  Write-Host "提示：若报错 0x800f0954，请在「Windows 设置 -> 时间和语言 -> 语言和区域 -> 中文选项 -> 光学字符识别」直接点击下载，或开启 Windows Update。" -ForegroundColor Yellow',
    '}',
  ].join('; ');

  const encodedInner = Buffer.from(psInner, 'utf16le').toString('base64');
  const launcherCmd = `Start-Process -FilePath '${resolveWindowsPowerShell5()}' -Verb RunAs -ArgumentList '-NoExit','-NoProfile','-ExecutionPolicy','Bypass','-EncodedCommand','${encodedInner}'`;
  const encodedLauncher = Buffer.from(launcherCmd, 'utf16le').toString('base64');

  try {
    await execFileAsync(
      resolveWindowsPowerShell5(),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encodedLauncher],
      { timeout: 15000, windowsHide: true },
    );
    return {
      started: true,
      message: '已弹出 Windows 管理员授权窗口，安装完成后请点击「重新检测 OCR 状态」。',
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      started: false,
      message: `未能拉起管理员安装窗口 (${msg})，请复制下方命令以管理员 PowerShell 手动执行。`,
    };
  }
}

export async function captureAndOcrAugmentCards(): Promise<OcrScanResult> {
  if (process.platform !== 'win32') {
    throw new Error(
      'Windows 原生屏幕文字识别仅在 Windows 游戏主机生效；当前平台请使用“模拟识别三选一”或在手机端浏览分栏。',
    );
  }

  const scriptPath = writeTempPowerShellScript('ocr-single', buildSingleShotOcrScript());
  try {
    const { stdout } = await execFileAsync(
      resolveWindowsPowerShell5(),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      { timeout: 12000, maxBuffer: 1024 * 1024, windowsHide: true },
    );
    const trimmed = stdout.trim();
    if (!trimmed) {
      return { lines: [], passUsed: 'none', windowSource: 'none' };
    }
    const parsed = JSON.parse(trimmed) as {
      passUsed?: OcrScanResult['passUsed'];
      windowSource?: OcrScanResult['windowSource'];
      windowRect?: { x: number; y: number; w: number; h: number };
      meanLuma?: number;
      lines?: unknown;
    };
    const lines = normalizeOcrLines(parsed.lines);
    diagLogger.info('OCR', '单次手动识图完成', {
      passUsed: parsed.passUsed,
      windowSource: parsed.windowSource,
      windowRect: parsed.windowRect,
      meanLuma: parsed.meanLuma,
      lineCount: lines.length,
      texts: lines.map((l) => l.text).slice(0, 16),
    });
    return {
      lines,
      passUsed: parsed.passUsed || 'combined',
      windowSource: parsed.windowSource || 'primary-screen',
      windowRect: parsed.windowRect,
      meanLuma: parsed.meanLuma,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    diagLogger.error('OCR', '单次手动识图失败', { error: msg });
    if (msg.includes('NO_ZH_OCR_PACK')) {
      throw new Error(formatMissingPackMessage());
    }
    throw new Error(`OCR 识别失败: ${msg}`);
  }
}

interface WorkerCallbacks {
  onAutoOcrResult: (result: OcrScanResult) => Promise<boolean> | boolean;
  onAutoOcrClosed: () => void;
  onStatusChanged?: (status: OcrEnvStatus) => void;
}

export class WindowsOcrService {
  private status: OcrEnvStatus = {
    ready: false,
    checking: process.platform === 'win32',
    installing: false,
    platform: process.platform,
    availableLanguages: [],
    error:
      process.platform === 'win32'
        ? undefined
        : '自动屏幕文字识别仅支持 Windows 游戏主机；当前系统请使用“模拟识别三选一”或在手机端浏览数据。',
    installCommand: ZH_OCR_INSTALL_COMMAND,
    workerState: 'stopped',
  };

  private worker: ChildProcess | null = null;
  private workerReady = false;
  private stdoutBuffer = '';
  private stderrTail = '';
  private restartAttempts = 0;
  private restartTimer: NodeJS.Timeout | null = null;
  private disposed = false;
  private lastPhase: GamePhase = 'Idle';
  private lastAutoEnabled = process.platform === 'win32';
  private lastPlayerLevel: number | null = null;
  private lastPlayerTakedowns: number | null = null;
  private cardsActive = false;
  private missStreak = 0;

  private pendingManual: {
    resolve: (result: OcrScanResult) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;

  constructor(private readonly callbacks: WorkerCallbacks) {}

  getStatus(): OcrEnvStatus {
    return { ...this.status };
  }

  private updateStatus(patch: Partial<OcrEnvStatus>): void {
    this.status = { ...this.status, ...patch };
    this.callbacks.onStatusChanged?.(this.getStatus());
  }

  async checkEnvironment(): Promise<OcrEnvStatus> {
    this.updateStatus({ checking: true });
    const result = await checkOcrEnvironment();
    this.status = {
      ...result,
      workerState: this.worker ? (this.workerReady ? 'running' : 'starting') : 'stopped',
      workerError: this.status.workerError,
    };
    this.callbacks.onStatusChanged?.(this.getStatus());
    this.reconcileWorker();
    return this.getStatus();
  }

  async installLanguagePack(): Promise<{ started: boolean; message: string }> {
    this.updateStatus({ installing: true });
    try {
      return await launchAdminOcrInstall();
    } finally {
      this.updateStatus({ installing: false });
    }
  }

  syncState(
    phase: GamePhase,
    autoOcrEnabled: boolean,
    playerLevel: number | null = null,
    playerTakedowns: number | null = null,
  ): void {
    const prevLevel = this.lastPlayerLevel;
    const prevTakedowns = this.lastPlayerTakedowns;
    const enteringMatch = this.lastPhase !== 'InGame' && phase === 'InGame';
    this.lastPhase = phase;
    this.lastAutoEnabled = autoOcrEnabled;
    this.lastPlayerLevel = playerLevel;
    this.lastPlayerTakedowns = playerTakedowns;
    if (enteringMatch) {
      this.restartAttempts = 0;
    }
    this.reconcileWorker();

    if (phase === 'InGame' && this.worker && this.workerReady) {
      if (playerLevel !== null && prevLevel !== playerLevel) {
        this.sendWorkerCommand(`LEVEL ${playerLevel}`);
      } else if (
        playerTakedowns !== null &&
        prevTakedowns !== null &&
        playerTakedowns > prevTakedowns
      ) {
        this.sendWorkerCommand('BURST');
      }
    }
  }

  private sendWorkerCommand(cmd: string): void {
    try {
      if (this.worker && this.worker.stdin?.writable) {
        this.worker.stdin.write(`${cmd}\n`);
      }
    } catch {
      // Ignore broken pipe.
    }
  }

  private reconcileWorker(): void {
    const shouldRun =
      !this.disposed &&
      process.platform === 'win32' &&
      this.status.ready &&
      this.lastAutoEnabled &&
      this.lastPhase === 'InGame';

    if (shouldRun && !this.worker && !this.restartTimer) {
      this.startWorker();
    } else if (!shouldRun) {
      if (this.restartTimer) {
        clearTimeout(this.restartTimer);
        this.restartTimer = null;
      }
      if (this.worker) {
        this.stopWorker();
      }
    }
  }

  private startWorker(): void {
    if (this.worker || process.platform !== 'win32') return;
    let scriptPath: string;
    try {
      scriptPath = writeTempPowerShellScript('ocr-worker', buildAutoOcrWorkerScript());
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.updateStatus({ workerState: 'error', workerError: `写入 OCR 脚本失败: ${msg}` });
      return;
    }

    const child = spawn(
      resolveWindowsPowerShell5(),
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', scriptPath],
      {
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      },
    );

    this.worker = child;
    this.workerReady = false;
    this.cardsActive = false;
    this.missStreak = 0;
    this.stdoutBuffer = '';
    this.stderrTail = '';
    diagLogger.info('OCR', '正在启动后台自动识图进程', {
      pid: child.pid,
      scriptPath,
    });
    this.updateStatus({ workerState: 'starting', workerError: undefined });

    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      this.stdoutBuffer += chunk;
      let nl = this.stdoutBuffer.indexOf('\n');
      while (nl !== -1) {
        const line = this.stdoutBuffer.slice(0, nl).trim();
        this.stdoutBuffer = this.stdoutBuffer.slice(nl + 1);
        if (line) this.handleWorkerLine(line);
        nl = this.stdoutBuffer.indexOf('\n');
      }
    });

    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      this.stderrTail = (this.stderrTail + chunk).slice(-500);
      if (chunk.trim()) {
        diagLogger.warn('OCR', '后台进程 stderr', { stderr: chunk.trim().slice(0, 300) });
      }
    });

    child.on('error', (err) => {
      diagLogger.error('OCR', '后台进程启动失败 (error 事件)', { error: err.message });
      if (this.worker === child) {
        this.worker = null;
        this.workerReady = false;
        this.cardsActive = false;
      }
      this.updateStatus({
        workerState: 'error',
        workerError: `启动 OCR 后台进程失败: ${err.message}`,
      });
      if (this.pendingManual) {
        const p = this.pendingManual;
        this.pendingManual = null;
        clearTimeout(p.timer);
        p.reject(new Error(`无法启动 Windows PowerShell OCR 进程: ${err.message}`));
      }
    });

    child.on('exit', (code) => {
      const wasActiveWorker = this.worker === child;
      if (wasActiveWorker) {
        this.worker = null;
        this.workerReady = false;
        this.cardsActive = false;
      }
      if (this.pendingManual) {
        const p = this.pendingManual;
        this.pendingManual = null;
        clearTimeout(p.timer);
        p.reject(new Error('OCR 后台进程已退出，请重试'));
      }
      if (wasActiveWorker && !this.disposed && this.lastPhase === 'InGame' && this.lastAutoEnabled) {
        const detail = this.stderrTail.trim();
        diagLogger.error('OCR', '对局中后台识图进程意外退出', {
          exitCode: code,
          stderr: detail.slice(0, 300),
          restartAttempts: this.restartAttempts,
        });
        this.updateStatus({
          workerState: 'error',
          workerError: detail
            ? `后台进程退出 (code=${code ?? 'null'}): ${detail.slice(0, 200)}`
            : `后台进程意外退出 (code=${code ?? 'null'})`,
        });
        if (this.restartAttempts < 3) {
          this.restartAttempts += 1;
          this.restartTimer = setTimeout(() => {
            this.restartTimer = null;
            this.reconcileWorker();
          }, 5000);
        }
      } else if (wasActiveWorker) {
        diagLogger.info('OCR', '后台自动识图进程已停止', { exitCode: code });
        this.updateStatus({ workerState: 'stopped' });
      }
    });
  }

  private handleWorkerLine(raw: string): void {
    try {
      const msg = JSON.parse(raw) as {
        type?: string;
        language?: string;
        windowFound?: boolean;
        meanLuma?: number;
        activeCols?: number;
        activeCols3?: number;
        activeCols4?: number;
        inBurst?: boolean;
        cardsShowing?: boolean;
        ocrRuns?: number;
        lastLineCount?: number;
        passUsed?: OcrScanResult['passUsed'];
        windowSource?: OcrScanResult['windowSource'];
        windowRect?: { x: number; y: number; w: number; h: number };
        lines?: unknown;
        error?: string;
      };
      if (msg.type === 'ready') {
        this.workerReady = true;
        this.restartAttempts = 0;
        diagLogger.info('OCR', '后台自动识图进程已就绪', { language: msg.language });
        this.updateStatus({ workerState: 'running', workerError: undefined });
        if (this.lastPlayerLevel !== null) {
          this.sendWorkerCommand(`LEVEL ${this.lastPlayerLevel}`);
        }
      } else if (msg.type === 'heartbeat') {
        diagLogger.info('OCR', '后台抓图心跳', {
          windowFound: msg.windowFound,
          windowRect: msg.windowRect,
          meanLuma: msg.meanLuma,
          activeCols: msg.activeCols,
          activeCols3: msg.activeCols3,
          activeCols4: msg.activeCols4,
          inBurst: msg.inBurst,
          cardsShowing: msg.cardsShowing,
          ocrRuns: msg.ocrRuns,
          lastLineCount: msg.lastLineCount,
        });
      } else if (msg.type === 'auto_ocr') {
        const result: OcrScanResult = {
          lines: normalizeOcrLines(msg.lines),
          passUsed: msg.passUsed || 'title-band',
          windowSource: msg.windowSource || 'game-window',
          windowRect: msg.windowRect,
          meanLuma: msg.meanLuma,
        };
        if (result.lines.length > 0) {
          diagLogger.info('OCR', '后台读到屏幕文字', {
            passUsed: result.passUsed,
            meanLuma: result.meanLuma,
            lineCount: result.lines.length,
            texts: result.lines.map((l) => l.text).slice(0, 16),
          });
        }
        void Promise.resolve(this.callbacks.onAutoOcrResult(result)).then((matchedCards) => {
          if (matchedCards) {
            this.missStreak = 0;
            if (!this.cardsActive) {
              this.cardsActive = true;
              this.sendWorkerCommand('CARDS 1');
            }
          } else if (this.cardsActive) {
            this.missStreak += 1;
            if (this.missStreak >= 2) {
              this.cardsActive = false;
              this.missStreak = 0;
              this.sendWorkerCommand('CARDS 0');
              this.callbacks.onAutoOcrClosed();
            }
          }
        });
      } else if (msg.type === 'closed') {
        diagLogger.info('OCR', '游戏窗口不可见，自动收起推荐卡片');
        this.cardsActive = false;
        this.missStreak = 0;
        this.callbacks.onAutoOcrClosed();
      } else if (msg.type === 'probe_error') {
        if (msg.error) {
          diagLogger.warn('OCR', '后台探测循环异常', { error: msg.error });
          this.updateStatus({ workerError: `探测异常: ${msg.error}` });
        }
      } else if (msg.type === 'manual_ocr') {
        const lines = normalizeOcrLines(msg.lines);
        diagLogger.info('OCR', '常驻进程手动识图返回', {
          passUsed: msg.passUsed,
          windowSource: msg.windowSource,
          windowRect: msg.windowRect,
          meanLuma: msg.meanLuma,
          lineCount: lines.length,
          texts: lines.map((l) => l.text).slice(0, 16),
        });
        if (this.pendingManual) {
          const p = this.pendingManual;
          this.pendingManual = null;
          clearTimeout(p.timer);
          p.resolve({
            lines,
            passUsed: msg.passUsed || 'combined',
            windowSource: msg.windowSource || 'game-window',
            windowRect: msg.windowRect,
            meanLuma: msg.meanLuma,
          });
        }
      } else if (msg.type === 'manual_error') {
        diagLogger.error('OCR', '常驻进程手动识图失败', { error: msg.error });
        if (this.pendingManual) {
          const p = this.pendingManual;
          this.pendingManual = null;
          clearTimeout(p.timer);
          p.reject(new Error(msg.error || 'OCR 识别失败'));
        }
      } else if (msg.type === 'error' && msg.error === 'NO_ZH_OCR_PACK') {
        diagLogger.warn('OCR', '后台进程报告缺少中文 OCR 组件');
        this.updateStatus({
          ready: false,
          workerState: 'error',
          error: formatMissingPackMessage(),
        });
      }
    } catch {
      // Ignore partial or unexpected stdout lines.
    }
  }

  private stopWorker(): void {
    const child = this.worker;
    if (!child) return;
    this.worker = null;
    this.workerReady = false;
    this.cardsActive = false;
    this.missStreak = 0;
    this.updateStatus({ workerState: 'stopped' });
    try {
      child.stdin?.write('QUIT\n');
    } catch {
      // Ignore broken pipe.
    }
    const killTimer = setTimeout(() => {
      try {
        if (!child.killed) child.kill();
      } catch {
        // Ignore already-exited process.
      }
    }, 1000);
    killTimer.unref();
  }

  async scanOnce(): Promise<OcrScanResult> {
    if (process.platform !== 'win32') {
      return captureAndOcrAugmentCards();
    }

    if (this.worker && this.workerReady && this.worker.stdin?.writable) {
      if (this.pendingManual) {
        clearTimeout(this.pendingManual.timer);
        this.pendingManual.reject(new Error('已被新的识图请求替代'));
        this.pendingManual = null;
      }
      try {
        return await new Promise<OcrScanResult>((resolve, reject) => {
          const timer = setTimeout(() => {
            if (this.pendingManual) {
              this.pendingManual = null;
              reject(new Error('WORKER_SCAN_TIMEOUT'));
            }
          }, 10000);
          this.pendingManual = { resolve, reject, timer };
          try {
            this.worker!.stdin!.write('SCAN\n');
          } catch (err) {
            clearTimeout(timer);
            this.pendingManual = null;
            reject(err instanceof Error ? err : new Error(String(err)));
          }
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg !== 'WORKER_SCAN_TIMEOUT') {
          throw err;
        }
        diagLogger.warn('OCR', '常驻进程手动识图超时，将重启后台进程并降级单次识图');
        this.stopWorker();
        this.reconcileWorker();
      }
    }

    const result = await captureAndOcrAugmentCards();
    if (!this.status.ready) {
      void this.checkEnvironment();
    }
    return result;
  }

  dispose(): void {
    this.disposed = true;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    if (this.pendingManual) {
      clearTimeout(this.pendingManual.timer);
      this.pendingManual.reject(new Error('应用已关闭'));
      this.pendingManual = null;
    }
    this.stopWorker();
  }
}
