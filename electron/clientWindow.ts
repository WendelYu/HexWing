import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { diagLogger } from '../server/logger.js';

export interface ClientWindowRect {
  x: number;
  y: number;
  w: number;
  h: number;
  visible: boolean;
  foreground: boolean;
}

function resolveWindowsPowerShell5(): string {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

const CLIENT_TRACKER_PS_SCRIPT = `
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class HexClientWin {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }

  [DllImport("shcore.dll")]
  private static extern int SetProcessDpiAwareness(int value);

  [DllImport("user32.dll")]
  private static extern bool SetProcessDPIAware();

  [DllImport("user32.dll", CharSet = CharSet.Unicode)]
  public static extern IntPtr FindWindowW(string lpClassName, string lpWindowName);

  [DllImport("user32.dll")]
  public static extern bool IsWindowVisible(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool IsIconic(IntPtr hWnd);

  [DllImport("user32.dll")]
  public static extern bool GetClientRect(IntPtr hWnd, out RECT lpRect);

  [DllImport("user32.dll")]
  public static extern bool ClientToScreen(IntPtr hWnd, ref POINT lpPoint);

  [DllImport("user32.dll")]
  public static extern IntPtr GetForegroundWindow();

  [DllImport("user32.dll")]
  public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

  public static void EnableDpiAwareness() {
    try {
      SetProcessDpiAwareness(2);
    } catch {
      try { SetProcessDPIAware(); } catch {}
    }
  }

  public static IntPtr FindClientHwnd() {
    IntPtr h = FindWindowW("RCLIENT", "League of Legends");
    if (h != IntPtr.Zero) return h;
    try {
      foreach (var p in Process.GetProcessesByName("LeagueClientUx")) {
        if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle;
      }
    } catch {}
    return IntPtr.Zero;
  }

  public static string PollJson() {
    IntPtr hwnd = FindClientHwnd();
    if (hwnd == IntPtr.Zero) return "{\\"visible\\":false,\\"foreground\\":false,\\"x\\":0,\\"y\\":0,\\"w\\":0,\\"h\\":0}";
    bool vis = IsWindowVisible(hwnd) && !IsIconic(hwnd);
    if (!vis) return "{\\"visible\\":false,\\"foreground\\":false,\\"x\\":0,\\"y\\":0,\\"w\\":0,\\"h\\":0}";
    RECT cr;
    if (!GetClientRect(hwnd, out cr)) return "{\\"visible\\":false,\\"foreground\\":false,\\"x\\":0,\\"y\\":0,\\"w\\":0,\\"h\\":0}";
    int w = cr.Right - cr.Left;
    int h = cr.Bottom - cr.Top;
    if (w < 400 || h < 240) return "{\\"visible\\":false,\\"foreground\\":false,\\"x\\":0,\\"y\\":0,\\"w\\":0,\\"h\\":0}";
    POINT pt = new POINT { X = 0, Y = 0 };
    ClientToScreen(hwnd, ref pt);
    IntPtr fgHwnd = GetForegroundWindow();
    bool fg = (fgHwnd == hwnd);
    if (!fg && fgHwnd != IntPtr.Zero) {
      uint pid1 = 0, pid2 = 0;
      GetWindowThreadProcessId(hwnd, out pid1);
      GetWindowThreadProcessId(fgHwnd, out pid2);
      if (pid1 != 0 && pid1 == pid2) fg = true;
    }
    return string.Format("{{\\"visible\\":true,\\"foreground\\":{0},\\"x\\":{1},\\"y\\":{2},\\"w\\":{3},\\"h\\":{4}}}", fg ? "true" : "false", pt.X, pt.Y, w, h);
  }
}
"@
[HexClientWin]::EnableDpiAwareness()
$last = ""
while ($true) {
  $line = [HexClientWin]::PollJson()
  if ($line -ne $last) {
    $last = $line
    [Console]::Out.WriteLine($line)
    [Console]::Out.Flush()
  }
  Start-Sleep -Milliseconds 320
}
`;

export class ClientWindowTracker {
  private child: ChildProcess | null = null;
  private buffer = '';
  private active = false;
  private lastRect: ClientWindowRect | null = null;

  constructor(private readonly onRectChanged: (rect: ClientWindowRect | null) => void) {}

  syncActive(shouldTrack: boolean): void {
    if (process.platform !== 'win32') return;
    if (shouldTrack === this.active) return;
    this.active = shouldTrack;
    if (shouldTrack) {
      this.startWorker();
    } else {
      this.stopWorker();
      if (this.lastRect !== null) {
        this.lastRect = null;
        this.onRectChanged(null);
      }
    }
  }

  private startWorker(): void {
    if (this.child) return;
    try {
      const encoded = Buffer.from(CLIENT_TRACKER_PS_SCRIPT, 'utf16le').toString('base64');
      const child = spawn(
        resolveWindowsPowerShell5(),
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] },
      );
      this.child = child;
      this.buffer = '';

      child.stdout?.on('data', (chunk: Buffer) => {
        this.buffer += chunk.toString('utf8');
        let idx = this.buffer.indexOf('\n');
        while (idx >= 0) {
          const line = this.buffer.slice(0, idx).trim();
          this.buffer = this.buffer.slice(idx + 1);
          if (line.startsWith('{') && line.endsWith('}')) {
            try {
              const parsed = JSON.parse(line) as ClientWindowRect;
              this.lastRect = parsed.visible ? parsed : null;
              this.onRectChanged(this.lastRect);
            } catch {
              // Ignore partial or malformed lines.
            }
          }
          idx = this.buffer.indexOf('\n');
        }
      });

      child.on('exit', () => {
        if (this.child === child) {
          this.child = null;
        }
      });
    } catch (err) {
      diagLogger.warn('ChampSelectOverlay', '启动客户端窗口定位服务失败', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  private stopWorker(): void {
    if (!this.child) return;
    const proc = this.child;
    this.child = null;
    try {
      proc.kill();
    } catch {
      // Already exited.
    }
  }

  dispose(): void {
    this.active = false;
    this.stopWorker();
  }
}
