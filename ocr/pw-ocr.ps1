# 完美客户端窗口 OCR（Windows PowerShell 5.1）。
# 只截取“你自己的”完美平台窗口 -> 临时 PNG -> Windows.Media.Ocr(zh-Hans-CN) -> 输出一行 JSON -> 删除临时图。
# 不读取进程内存、不注入、不抓包、不读日志/Cookie/Token、不模拟点击。
# 前置：以管理员运行一次
#   Get-WindowsCapability -Online | Where-Object Name -like 'Language.OCR*zh-CN*' | Add-WindowsCapability -Online
# TODO：未在真实完美客户端上验证；窗口标题与昵称区域需要实机校准。
# -Crop "x,y,w,h"：相对窗口的比例（0–1）。完美队伍面板是“头像+昵称”的竖排列表，
#   建议只截昵称列（跳过左侧头像和队长★），例如 -Crop "0.08,0.15,0.22,0.6"（需实机校准）。
param([string]$TitlePattern = '完美', [int]$Scale = 2, [string]$Crop = '')
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Out-Json($o) { $o | ConvertTo-Json -Depth 5 -Compress }
try {
  Add-Type -AssemblyName System.Drawing
  Add-Type -AssemblyName System.Runtime.WindowsRuntime
  Add-Type @'
using System; using System.Runtime.InteropServices;
public static class PwWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr hdc, uint flags);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
}
'@
  $proc = Get-Process | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowTitle -like "*$TitlePattern*" } | Select-Object -First 1
  if (-not $proc) { Out-Json @{ error = "未找到标题包含“$TitlePattern”的窗口；请打开完美平台并确认窗口标题。" }; exit 0 }
  $h = $proc.MainWindowHandle
  if ([PwWin]::IsIconic($h)) { Out-Json @{ error = '完美窗口已最小化，无法截图。' }; exit 0 }
  $r = New-Object PwWin+RECT; [void][PwWin]::GetWindowRect($h, [ref]$r)
  $w = $r.R - $r.L; $hh = $r.B - $r.T
  $bmp = New-Object System.Drawing.Bitmap $w, $hh
  $g = [System.Drawing.Graphics]::FromImage($bmp); $hdc = $g.GetHdc()
  $ok = [PwWin]::PrintWindow($h, $hdc, 2)   # PW_RENDERFULLCONTENT，Electron 窗口被遮挡时也能截
  $g.ReleaseHdc($hdc)
  if (-not $ok) { $g.CopyFromScreen($r.L, $r.T, 0, 0, $bmp.Size) }
  $g.Dispose()
  if ($Crop) {
    $c = $Crop.Split(',') | ForEach-Object { [double]$_ }
    $rect = New-Object System.Drawing.Rectangle ([int]($c[0] * $w)), ([int]($c[1] * $hh)), ([int]($c[2] * $w)), ([int]($c[3] * $hh))
    $cropped = $bmp.Clone($rect, $bmp.PixelFormat); $bmp.Dispose(); $bmp = $cropped; $w = $rect.Width; $hh = $rect.Height
  }
  $big = New-Object System.Drawing.Bitmap $bmp, ($w * $Scale), ($hh * $Scale)   # 放大提高小字号识别率
  $tmp = Join-Path $env:TEMP ("five-ocr-" + [guid]::NewGuid().ToString('N') + '.png')
  $big.Save($tmp, [System.Drawing.Imaging.ImageFormat]::Png); $big.Dispose(); $bmp.Dispose()
  try {
    $asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    function Await($op, [Type]$t) { $task = $asTask.MakeGenericMethod($t).Invoke($null, @($op)); [void]$task.Wait(15000); $task.Result }
    [void][Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
    [void][Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
    [void][Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
    $lang = New-Object Windows.Globalization.Language 'zh-Hans-CN'
    $engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
    if (-not $engine) { Out-Json @{ error = '未安装简体中文 OCR 语言包（Language.OCR~~~zh-CN）。' }; exit 0 }
    $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($tmp)) ([Windows.Storage.StorageFile])
    $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $sb = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $res = Await ($engine.RecognizeAsync($sb)) ([Windows.Media.Ocr.OcrResult])
    $stream.Dispose()
    $lines = @(); foreach ($l in $res.Lines) { $b = $l.Words[0].BoundingRect; $lines += @{ text = $l.Text; x = [int]($b.X / $Scale); y = [int]($b.Y / $Scale) } }
    Out-Json @{ width = $w; height = $hh; lines = $lines }
  } finally { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue }
} catch { Out-Json @{ error = $_.Exception.Message } }
