$ErrorActionPreference = 'SilentlyContinue'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]

$hasZh = $false
try {
  $langs = @([Windows.Media.Ocr.OcrEngine]::AvailableRecognizerLanguages)
  foreach ($l in $langs) {
    if ($l.LanguageTag -like 'zh*') {
      $hasZh = $true
      break
    }
  }
} catch {}

if (-not $hasZh) {
  $isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
  if ($isAdmin) {
    Start-Process -FilePath "$env:SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe" -WindowStyle Hidden -ArgumentList '-NoProfile','-ExecutionPolicy','Bypass','-Command','Add-WindowsCapability -Online -Name "Language.OCR~~~zh-CN~0.0.1.0" | Out-Null'
  }
}
