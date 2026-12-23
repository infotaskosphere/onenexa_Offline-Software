# Clicks through OneNexaSetup.exe on the Windows build machine, pictures every page, and checks what it left behind.
# Pictures are printed into the build log as base64 ("SHOT name data"), so they can be seen without the artifact.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
Add-Type @"
using System; using System.Text; using System.Runtime.InteropServices;
public static class W {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr h, int id);
  [DllImport("user32.dll")] public static extern bool IsWindowEnabled(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
}
"@

function Window {
  for ($i = 0; $i -lt 120; $i++) {
    $p = Get-Process | Where-Object { $_.MainWindowTitle -like 'OneNexa Setup*' } | Select-Object -First 1
    if ($p) { return $p.MainWindowHandle }
    Start-Sleep -Milliseconds 500
  }
  throw 'The setup window did not appear.'
}
function Shot($name) {
  $h = Window
  $r = New-Object W+RECT; [void][W]::GetWindowRect($h, [ref]$r)
  $bmp = New-Object System.Drawing.Bitmap ($r.R - $r.L), ($r.B - $r.T)
  $g = [System.Drawing.Graphics]::FromImage($bmp); $dc = $g.GetHdc()
  [void][W]::PrintWindow($h, $dc, 2); $g.ReleaseHdc($dc); $g.Dispose()
  $ms = New-Object System.IO.MemoryStream
  $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  Write-Host "SHOT $name $([Convert]::ToBase64String($ms.ToArray()))"
}
function ButtonText { $s = New-Object System.Text.StringBuilder 100; [void][W]::GetWindowText([W]::GetDlgItem((Window), 1), $s, 100); $s.ToString().Replace('&', '') }
function Press { $h = Window; [void][W]::PostMessage($h, 0x0111, [IntPtr]1, [W]::GetDlgItem($h, 1)); Start-Sleep -Seconds 2 }

Start-Process dist\OneNexaSetup.exe
[void](Window); Start-Sleep -Seconds 3
Shot '1-welcome';  Press
Shot '2-folder';   Press
Shot '3-options';  $h = Window; [void][W]::PostMessage($h, 0x0111, [IntPtr]1, [W]::GetDlgItem($h, 1))
Start-Sleep -Milliseconds 1500; Shot '4-installing'
for ($i = 0; $i -lt 240 -and (ButtonText) -ne 'Finish'; $i++) {
  if ((ButtonText) -like 'Next*' -and [W]::IsWindowEnabled([W]::GetDlgItem((Window), 1))) { Press }
  Start-Sleep -Seconds 1
}
if ((ButtonText) -ne 'Finish') { throw "Setup did not reach Finish (button says '$(ButtonText)')." }
Shot '5-finish'; Press
Start-Sleep -Seconds 8
Get-Process OneNexa -ErrorAction SilentlyContinue | Stop-Process -Force

$icon = Join-Path ([Environment]::GetFolderPath('Desktop')) 'OneNexa.lnk'
if (-not (Test-Path $icon)) { throw 'No desktop icon after setup with the box ticked.' }
if ((Get-ItemProperty 'HKCU:\Software\OneNexa').StartWithWindows -ne 1) { throw 'Start-with-Windows choice was not saved.' }

# An update (what OneNexa runs for "Download and Install") stays silent and leaves a deleted icon deleted.
Remove-Item $icon
$u = Start-Process dist\OneNexaSetup.exe -ArgumentList '/S', '--updated' -PassThru
if (-not $u.WaitForExit(300000) -or $u.ExitCode -ne 0) { throw "Silent update failed ($($u.ExitCode))." }
if (Test-Path $icon) { throw 'The update brought back a desktop icon that had been removed.' }
Write-Host 'OK: setup wizard and silent update work.'
