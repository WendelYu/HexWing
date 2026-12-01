import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { OcrTextLine } from '../server/augmentMatcher.js';

const execFileAsync = promisify(execFile);

const WIN_OCR_PS_SCRIPT = `
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Runtime.WindowsRuntime

$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.SoftwareBitmap, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Storage.Streams.InMemoryRandomAccessStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

function Await-WinRT {
  param([object]$AsyncOp, [Type]$ResultType)
  $m = [WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.IsGenericMethodDefinition -and $_.GetParameters().Count -eq 1
  } | Select-Object -First 1
  $task = $m.MakeGenericMethod($ResultType).Invoke($null, @($AsyncOp))
  $task.Wait()
  return $task.Result
}

$lang = [Windows.Globalization.Language]::new('zh-Hans-CN')
if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
} else {
  $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}

if ($null -eq $engine) {
  Write-Error 'NO_ZH_OCR_PACK'
  exit 2
}

$bounds = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
$sw = [int]$bounds.Width
$sh = [int]$bounds.Height
$x = [int]($sw * 0.12)
$y = [int]($sh * 0.18)
$w = [int]($sw * 0.76)
$h = [int]($sh * 0.44)

$bmp = New-Object System.Drawing.Bitmap($w, $h)
$gfx = [System.Drawing.Graphics]::FromImage($bmp)
$mem = New-Object System.IO.MemoryStream
try {
  $gfx.CopyFromScreen($x, $y, 0, 0, $bmp.Size)
  $bmp.Save($mem, [System.Drawing.Imaging.ImageFormat]::Bmp)
  $bytes = $mem.ToArray()
} finally {
  $gfx.Dispose()
  $bmp.Dispose()
  $mem.Dispose()
}

$ras = New-Object Windows.Storage.Streams.InMemoryRandomAccessStream
$writer = New-Object Windows.Storage.Streams.DataWriter($ras)
$writer.WriteBytes($bytes)
$null = $writer.StoreAsync().GetResults()
$writer.DetachStream() | Out-Null
$ras.Seek(0)

$decoder = Await-WinRT ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($ras)) ([Windows.Graphics.Imaging.BitmapDecoder])
$softBmp = Await-WinRT ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
$ocrResult = Await-WinRT ($engine.RecognizeAsync($softBmp)) ([Windows.Media.Ocr.OcrResult])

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
  $fullCx = ($x + $localCx) / [double]$sw
  $out += [PSCustomObject]@{
    text = $line.Text
    cx = [Math]::Round($fullCx, 4)
  }
}

if ($out.Count -eq 0) {
  Write-Output '[]'
} else {
  $out | ConvertTo-Json -Compress
}
`;

export async function captureAndOcrAugmentCards(): Promise<OcrTextLine[]> {
  if (process.platform !== 'win32') {
    throw new Error(
      'Windows 原生屏幕文字识别仅在 Windows 游戏主机生效；当前平台请使用“模拟识别三选一”或在手机端浏览分栏。',
    );
  }

  const encoded = Buffer.from(WIN_OCR_PS_SCRIPT, 'utf16le').toString('base64');
  try {
    const { stdout } = await execFileAsync(
      'powershell',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', encoded],
      { timeout: 6000, maxBuffer: 1024 * 1024 },
    );
    const trimmed = stdout.trim();
    if (!trimmed) return [];
    const parsed = JSON.parse(trimmed) as OcrTextLine | OcrTextLine[];
    return Array.isArray(parsed) ? parsed : [parsed];
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.includes('NO_ZH_OCR_PACK')) {
      throw new Error(
        '系统缺少简体中文 OCR 语言组件。请在 Windows 设置 -> 时间和语言 -> 语言 中确认已安装中文语言包，或用管理员 PowerShell 运行 Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0"',
      );
    }
    throw new Error(`OCR 识别失败: ${msg}`);
  }
}
