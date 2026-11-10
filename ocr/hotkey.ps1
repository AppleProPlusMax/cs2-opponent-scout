# 可选：注册全局热键 Ctrl+Shift+F9。按下后运行 pw-ocr.ps1，并把识别出的文本行发给本机助手（127.0.0.1）。
# 结果只出现在“选图助手”的 OCR 候选里，必须由你确认后才会查询。
# TODO：未在真实 Windows 上测试。用法：powershell -ExecutionPolicy Bypass -File ocr\hotkey.ps1 [-Port 3210]
param([int]$Port = 3210, [string]$TitlePattern = '完美')
Add-Type -AssemblyName System.Windows.Forms
Add-Type -ReferencedAssemblies System.Windows.Forms @'
using System; using System.Runtime.InteropServices; using System.Windows.Forms;
public class FiveHotkey : Form {
  [DllImport("user32.dll")] static extern bool RegisterHotKey(IntPtr h, int id, uint mod, uint vk);
  [DllImport("user32.dll")] static extern bool UnregisterHotKey(IntPtr h, int id);
  public event EventHandler Pressed;
  public FiveHotkey() { ShowInTaskbar = false; WindowState = FormWindowState.Minimized; Load += (s, e) => { Visible = false; if (!RegisterHotKey(Handle, 1, 0x0002 | 0x0004 | 0x4000, 0x78)) MessageBox.Show("Ctrl+Shift+F9 已被占用"); }; }
  protected override void WndProc(ref Message m) { if (m.Msg == 0x0312 && Pressed != null) Pressed(this, EventArgs.Empty); base.WndProc(ref m); }
  protected override void OnFormClosed(FormClosedEventArgs e) { UnregisterHotKey(Handle, 1); base.OnFormClosed(e); }
}
'@
$script = Join-Path $PSScriptRoot 'pw-ocr.ps1'
$form = New-Object FiveHotkey
$form.add_Pressed({
  $json = & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $script -TitlePattern $TitlePattern | Select-Object -Last 1
  try {
    $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
    Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/ocr/result" -Method Post -ContentType 'application/json; charset=utf-8' -Headers @{ 'X-Scout-Local' = '1' } -Body $bytes | Out-Null
    [Console]::Beep(880, 80)
  } catch { [Console]::Beep(220, 200) }
})
Write-Host "FIVE OCR 热键已就绪：Ctrl+Shift+F9（Ctrl+C 退出）"
[System.Windows.Forms.Application]::Run($form)
