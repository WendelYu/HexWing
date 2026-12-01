import { type ChildProcess, execFile, spawn } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import type { GamePhase, OcrEnvStatus } from '../shared/types.js';
import type { OcrTextLine } from '../server/augmentMatcher.js';

const execFileAsync = promisify(execFile);

export const ZH_OCR_INSTALL_COMMAND =
  'Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"';

export function resolveWindowsPowerShell5(): string {
  const sysRoot = process.env.SystemRoot || process.env.WINDIR || 'C:\\Windows';
  return path.join(sysRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

const WINRT_PREAMBLE = String.raw`
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrResult, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Graphics.Imaging, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.DataWriter, Windows.Storage.Streams, ContentType = WindowsRuntime]

$asTaskGeneric = ([WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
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

  return [PSCustomObject]@{
    engine = $engine
    selectedTag = $selectedTag
    availableTags = $tags
  }
}
`;

const SCREEN_HELPER_BLOCK = String.raw`
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;

public static class HexWingScreenHelper {
  [DllImport("user32.dll")]
  public static extern bool SetProcessDPIAware();

  public static void AnalyzeCrop(
      Bitmap bmp,
      byte[] gridOut,
      out double darkRatio,
      out double col0Dark,
      out double col1Dark,
      out double col2Dark) {
    int w = bmp.Width;
    int h = bmp.Height;
    Rectangle rect = new Rectangle(0, 0, w, h);
    BitmapData data = bmp.LockBits(rect, ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    int stride = Math.Abs(data.Stride);
    byte[] raw = new byte[stride * h];
    Marshal.Copy(data.Scan0, raw, 0, raw.Length);
    bmp.UnlockBits(data);

    int cols = 24;
    int rows = 12;
    int darkTotal = 0;
    int totalSamples = 0;
    int[] colDark = new int[3];
    int[] colSamples = new int[3];

    for (int r = 0; r < rows; r++) {
      double ry = (r + 0.5) / rows;
      int py = Math.Min(h - 1, Math.Max(0, (int)(ry * h)));
      int rowOff = py * stride;
      for (int c = 0; c < cols; c++) {
        double rx = (c + 0.5) / cols;
        int px = Math.Min(w - 1, Math.Max(0, (int)(rx * w)));
        int idx = rowOff + px * 3;
        int b = raw[idx];
        int g = raw[idx + 1];
        int red = raw[idx + 2];
        int luma = (red * 77 + g * 150 + b * 29) >> 8;
        gridOut[r * cols + c] = (byte)luma;

        if (ry >= 0.16 && ry <= 0.88) {
          int slot = -1;
          if (rx >= 0.04 && rx <= 0.29) slot = 0;
          else if (rx >= 0.37 && rx <= 0.63) slot = 1;
          else if (rx >= 0.71 && rx <= 0.96) slot = 2;

          if (slot >= 0) {
            totalSamples++;
            colSamples[slot]++;
            if (luma < 88) {
              darkTotal++;
              colDark[slot]++;
            }
          }
        }
      }
    }

    darkRatio = totalSamples > 0 ? (double)darkTotal / totalSamples : 0.0;
    col0Dark = colSamples[0] > 0 ? (double)colDark[0] / colSamples[0] : 0.0;
    col1Dark = colSamples[1] > 0 ? (double)colDark[1] / colSamples[1] : 0.0;
    col2Dark = colSamples[2] > 0 ? (double)colDark[2] / colSamples[2] : 0.0;
  }
}
'@

try { $null = [HexWingScreenHelper]::SetProcessDPIAware() } catch {}

function Get-HexWingCropBounds {
  $bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $sw = [int]$bounds.Width
  $sh = [int]$bounds.Height
  $refW = [Math]::Min($sw, [int]($sh * 1.78))
  $originX = [int](($sw - $refW) / 2)
  $x = $bounds.X + $originX + [int]($refW * 0.12)
  $y = $bounds.Y + [int]($sh * 0.18)
  $w = [Math]::Max(320, [int]($refW * 0.76))
  $h = [Math]::Max(180, [int]($sh * 0.46))
  return [PSCustomObject]@{ sw = $sw; sh = $sh; x = $x; y = $y; w = $w; h = $h }
}

function Invoke-HexWingBitmapOcr {
  param(
    [object]$Engine,
    [System.Drawing.Bitmap]$Bitmap,
    [int]$CropX,
    [int]$ScreenWidth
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
    foreach ($line in $ocrResult.Lines) {
      if ($line.Words.Count -eq 0) { continue }
      $minX = [double]::MaxValue
      $maxX = 0.0
      foreach ($word in $line.Words) {
        $rect = $word.BoundingRect
        if ($rect.X -lt $minX) { $minX = $rect.X }
        if (($rect.X + $rect.Width) -gt $maxX) { $maxX = $rect.X + $rect.Width }
      }
      $localCx = ($minX + $maxX) / 2.0
      $fullCx = ($CropX + $localCx) / [double]$ScreenWidth
      $out += [PSCustomObject]@{
        text = $line.Text
        cx = [Math]::Round($fullCx, 4)
      }
    }
    return $out
  } finally {
    if ($softBmp -is [System.IDisposable]) { $softBmp.Dispose() }
    if ($writer) { $writer.Dispose() }
    if ($ras) { $ras.Dispose() }
    $mem.Dispose()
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

$crop = Get-HexWingCropBounds
$bmp = New-Object System.Drawing.Bitmap($crop.w, $crop.h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
try {
  $gfx.CopyFromScreen($crop.x, $crop.y, 0, 0, $bmp.Size)
  $lines = Invoke-HexWingBitmapOcr -Engine $res.engine -Bitmap $bmp -CropX $crop.x -ScreenWidth $crop.sw
  if ($lines.Count -eq 0) {
    Write-Output '[]'
  } else {
    ConvertTo-Json -InputObject @($lines) -Compress
  }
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
$res = Resolve-HexWingOcrEngine
if ($null -eq $res.engine) {
  [PSCustomObject]@{ type = 'error'; error = 'NO_ZH_OCR_PACK' } | ConvertTo-Json -Compress
  exit 2
}

${SCREEN_HELPER_BLOCK}

$engine = $res.engine
$crop = Get-HexWingCropBounds
$bmp = New-Object System.Drawing.Bitmap($crop.w, $crop.h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
$curGrid = New-Object byte[] 288
$prevGrid = New-Object byte[] 288
$lastOcrGrid = New-Object byte[] 288
$hasPrev = $false
$hasLastOcr = $false
$stableTicks = 0
$closedTicks = 0

[PSCustomObject]@{ type = 'ready'; language = $res.selectedTag } | ConvertTo-Json -Compress

try {
  $readTask = [Console]::In.ReadLineAsync()
  while ($true) {
    $signaled = $false
    try {
      $signaled = $readTask.Wait(1100)
    } catch {
      break
    }

    if ($signaled) {
      $cmd = $readTask.Result
      if ($null -eq $cmd) { break }
      $cmd = $cmd.Trim().ToUpperInvariant()
      $readTask = [Console]::In.ReadLineAsync()

      if ($cmd -eq 'QUIT') { break }
      if ($cmd -eq 'SCAN') {
        try {
          $nextCrop = Get-HexWingCropBounds
          if ($nextCrop.w -ne $crop.w -or $nextCrop.h -ne $crop.h) {
            $gfx.Dispose()
            $bmp.Dispose()
            $crop = $nextCrop
            $bmp = New-Object System.Drawing.Bitmap($crop.w, $crop.h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
            $gfx = [System.Drawing.Graphics]::FromImage($bmp)
          } else {
            $crop = $nextCrop
          }
          $gfx.CopyFromScreen($crop.x, $crop.y, 0, 0, $bmp.Size)
          $lines = Invoke-HexWingBitmapOcr -Engine $engine -Bitmap $bmp -CropX $crop.x -ScreenWidth $crop.sw
          [PSCustomObject]@{ type = 'manual_ocr'; lines = @($lines) } | ConvertTo-Json -Depth 4 -Compress
        } catch {
          [PSCustomObject]@{ type = 'manual_error'; error = $_.Exception.Message } | ConvertTo-Json -Compress
        }
      }
      continue
    }

    try {
      $nextCrop = Get-HexWingCropBounds
      if ($nextCrop.w -ne $crop.w -or $nextCrop.h -ne $crop.h) {
        $gfx.Dispose()
        $bmp.Dispose()
        $crop = $nextCrop
        $bmp = New-Object System.Drawing.Bitmap($crop.w, $crop.h, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
        $gfx = [System.Drawing.Graphics]::FromImage($bmp)
        $hasPrev = $false
        $hasLastOcr = $false
        $stableTicks = 0
      } else {
        $crop = $nextCrop
      }

      $gfx.CopyFromScreen($crop.x, $crop.y, 0, 0, $bmp.Size)
      [double]$darkRatio = 0.0
      [double]$c0 = 0.0
      [double]$c1 = 0.0
      [double]$c2 = 0.0
      [HexWingScreenHelper]::AnalyzeCrop($bmp, $curGrid, [ref]$darkRatio, [ref]$c0, [ref]$c1, [ref]$c2)

      $isCandidate = ($darkRatio -ge 0.44) -and ($c0 -ge 0.36) -and ($c1 -ge 0.36) -and ($c2 -ge 0.36)

      $frameDiff = 999.0
      if ($hasPrev) {
        $sum = 0
        for ($i = 0; $i -lt 288; $i++) {
          $sum += [Math]::Abs([int]$curGrid[$i] - [int]$prevGrid[$i])
        }
        $frameDiff = $sum / 288.0
      }
      [System.Buffer]::BlockCopy($curGrid, 0, $prevGrid, 0, 288)
      $hasPrev = $true

      if ($isCandidate) {
        $closedTicks = 0
        if ($frameDiff -le 11.0) {
          $stableTicks++
        } else {
          $stableTicks = 0
        }

        if ($stableTicks -ge 1) {
          $titleChanged = $true
          if ($hasLastOcr) {
            $tSum = 0
            # Title band rows 2..7 (48..191)
            for ($i = 48; $i -lt 192; $i++) {
              $tSum += [Math]::Abs([int]$curGrid[$i] - [int]$lastOcrGrid[$i])
            }
            $titleDiff = $tSum / 144.0
            $titleChanged = ($titleDiff -gt 9.0)
          }

          if ($titleChanged) {
            [System.Buffer]::BlockCopy($curGrid, 0, $lastOcrGrid, 0, 288)
            $hasLastOcr = $true
            $lines = Invoke-HexWingBitmapOcr -Engine $engine -Bitmap $bmp -CropX $crop.x -ScreenWidth $crop.sw
            if ($lines.Count -gt 0) {
              [PSCustomObject]@{ type = 'auto_ocr'; lines = @($lines) } | ConvertTo-Json -Depth 4 -Compress
            }
          }
        }
      } else {
        $stableTicks = 0
        if ($hasLastOcr -and ($darkRatio -lt 0.32)) {
          $closedTicks++
          if ($closedTicks -ge 2) {
            $hasLastOcr = $false
            $closedTicks = 0
            [PSCustomObject]@{ type = 'closed' } | ConvertTo-Json -Compress
          }
        }
      }
    } catch {
      # Keep probe loop resilient across transient lock-screen or alt-tab states.
    }
  }
} finally {
  $gfx.Dispose()
  $bmp.Dispose()
}
`;
}

function formatMissingPackMessage(): string {
  return '系统缺少简体中文 OCR 语言组件。可点击弹窗内「一键管理员安装」，或以管理员 PowerShell 运行 Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"';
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
    };
  }

  const encoded = Buffer.from(buildCheckOcrScript(), 'utf16le').toString('base64');
  try {
    const { stdout } = await execFileAsync(
      resolveWindowsPowerShell5(),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 10000, maxBuffer: 512 * 1024 },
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
      };
    }
    const parsed = JSON.parse(trimmed) as {
      ready?: boolean;
      selectedLanguage?: string;
      availableLanguages?: string[];
      error?: string;
    };
    const ready = Boolean(parsed.ready);
    return {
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
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ready: false,
      checking: false,
      installing: false,
      platform: 'win32',
      availableLanguages: [],
      error: `检测 OCR 组件失败: ${msg}`,
      installCommand: ZH_OCR_INSTALL_COMMAND,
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
      { timeout: 15000 },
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

export async function captureAndOcrAugmentCards(): Promise<OcrTextLine[]> {
  if (process.platform !== 'win32') {
    throw new Error(
      'Windows 原生屏幕文字识别仅在 Windows 游戏主机生效；当前平台请使用“模拟识别三选一”或在手机端浏览分栏。',
    );
  }

  const encoded = Buffer.from(buildSingleShotOcrScript(), 'utf16le').toString('base64');
  try {
    const { stdout } = await execFileAsync(
      resolveWindowsPowerShell5(),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 8000, maxBuffer: 1024 * 1024 },
    );
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed) as OcrTextLine | OcrTextLine[];
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('NO_ZH_OCR_PACK')) {
      throw new Error(formatMissingPackMessage());
    }
    throw new Error(`OCR 识别失败: ${msg}`);
  }
}

interface WorkerCallbacks {
  onAutoOcrLines: (lines: OcrTextLine[]) => void;
  onAutoOcrClosed: () => void;
  onWorkerOcrMissing?: () => void;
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
  };

  private worker: ChildProcess | null = null;
  private workerReady = false;
  private stdoutBuffer = '';
  private disposed = false;
  private lastPhase: GamePhase = 'Idle';
  private lastAutoEnabled = process.platform === 'win32';
  private pendingManual: {
    resolve: (lines: OcrTextLine[]) => void;
    reject: (err: Error) => void;
    timer: NodeJS.Timeout;
  } | null = null;

  constructor(private readonly callbacks: WorkerCallbacks) {}

  getStatus(): OcrEnvStatus {
    return { ...this.status };
  }

  async checkEnvironment(): Promise<OcrEnvStatus> {
    this.status = { ...this.status, checking: true };
    const result = await checkOcrEnvironment();
    this.status = result;
    this.reconcileWorker();
    return this.getStatus();
  }

  async installLanguagePack(): Promise<{ started: boolean; message: string }> {
    this.status = { ...this.status, installing: true };
    try {
      return await launchAdminOcrInstall();
    } finally {
      this.status = { ...this.status, installing: false };
    }
  }

  syncState(phase: GamePhase, autoOcrEnabled: boolean): void {
    this.lastPhase = phase;
    this.lastAutoEnabled = autoOcrEnabled;
    this.reconcileWorker();
  }

  private reconcileWorker(): void {
    const shouldRun =
      !this.disposed &&
      process.platform === 'win32' &&
      this.status.ready &&
      this.lastAutoEnabled &&
      this.lastPhase === 'InGame';

    if (shouldRun && !this.worker) {
      this.startWorker();
    } else if (!shouldRun && this.worker) {
      this.stopWorker();
    }
  }

  private startWorker(): void {
    if (this.worker || process.platform !== 'win32') return;
    const encoded = Buffer.from(buildAutoOcrWorkerScript(), 'utf16le').toString('base64');
    const child = spawn(
      resolveWindowsPowerShell5(),
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      {
        stdio: ['pipe', 'pipe', 'ignore'],
        windowsHide: true,
      },
    );

    this.worker = child;
    this.workerReady = false;
    this.stdoutBuffer = '';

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

    child.on('exit', () => {
      if (this.worker === child) {
        this.worker = null;
        this.workerReady = false;
      }
      if (this.pendingManual) {
        const p = this.pendingManual;
        this.pendingManual = null;
        clearTimeout(p.timer);
        p.reject(new Error('OCR 后台进程已退出，请重试'));
      }
    });
  }

  private handleWorkerLine(raw: string): void {
    try {
      const msg = JSON.parse(raw) as {
        type?: string;
        lines?: OcrTextLine | OcrTextLine[];
        error?: string;
      };
      if (msg.type === 'ready') {
        this.workerReady = true;
      } else if (msg.type === 'auto_ocr') {
        const lines = Array.isArray(msg.lines)
          ? msg.lines
          : msg.lines
            ? [msg.lines]
            : [];
        if (lines.length > 0) {
          this.callbacks.onAutoOcrLines(lines);
        }
      } else if (msg.type === 'closed') {
        this.callbacks.onAutoOcrClosed();
      } else if (msg.type === 'manual_ocr') {
        if (this.pendingManual) {
          const p = this.pendingManual;
          this.pendingManual = null;
          clearTimeout(p.timer);
          const lines = Array.isArray(msg.lines)
            ? msg.lines
            : msg.lines
              ? [msg.lines]
              : [];
          p.resolve(lines);
        }
      } else if (msg.type === 'manual_error') {
        if (this.pendingManual) {
          const p = this.pendingManual;
          this.pendingManual = null;
          clearTimeout(p.timer);
          p.reject(new Error(msg.error || 'OCR 识别失败'));
        }
      } else if (msg.type === 'error' && msg.error === 'NO_ZH_OCR_PACK') {
        this.status = {
          ...this.status,
          ready: false,
          error: formatMissingPackMessage(),
        };
        this.callbacks.onWorkerOcrMissing?.();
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

  async scanOnce(): Promise<OcrTextLine[]> {
    if (process.platform !== 'win32') {
      return captureAndOcrAugmentCards();
    }

    if (this.worker && this.workerReady && this.worker.stdin?.writable) {
      if (this.pendingManual) {
        clearTimeout(this.pendingManual.timer);
        this.pendingManual.reject(new Error('已被新的识图请求替代'));
        this.pendingManual = null;
      }
      return await new Promise<OcrTextLine[]>((resolve, reject) => {
        const timer = setTimeout(() => {
          if (this.pendingManual) {
            this.pendingManual = null;
            reject(new Error('OCR 识别超时'));
          }
        }, 5000);
        this.pendingManual = { resolve, reject, timer };
        try {
          this.worker!.stdin!.write('SCAN\n');
        } catch (err) {
          clearTimeout(timer);
          this.pendingManual = null;
          reject(err instanceof Error ? err : new Error(String(err)));
        }
      });
    }

    const lines = await captureAndOcrAugmentCards();
    if (!this.status.ready) {
      void this.checkEnvironment();
    }
    return lines;
  }

  dispose(): void {
    this.disposed = true;
    if (this.pendingManual) {
      clearTimeout(this.pendingManual.timer);
      this.pendingManual.reject(new Error('应用已关闭'));
      this.pendingManual = null;
    }
    this.stopWorker();
  }
}
