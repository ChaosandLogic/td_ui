# Start the show in TouchPlayer on one monitor, and the web UI fullscreen on another.
# Displays are numbered left to right. On this machine:
#   1 = 1920x1080 at the left (primary): web UI
#   2 = 1280x1024 to its right: TouchPlayer
#
# Test now:
#   .\touchdesigner\scripts\launch-touchplayer.ps1
# Run at the next logon:
#   .\touchdesigner\scripts\launch-touchplayer.ps1 -InstallStartup

param(
  [string]$ToePath,
  [string]$PlayerExe = "C:\Program Files\Derivative\TouchDesigner\bin\TouchPlayer.exe",
  [int]$Display = 2,
  [int]$BrowserDisplay = 1,
  [string]$UiUrl = "http://127.0.0.1:8787/",
  [switch]$InstallStartup
)

$ErrorActionPreference = "Stop"

if (-not $ToePath) {
  $ToePath = "C:\Users\Glen-M\Handoff\touchdesigner\accenture-Glen.toe"
}
$ToePath = (Resolve-Path -LiteralPath $ToePath).Path

if (-not (Test-Path -LiteralPath $PlayerExe)) {
  $PlayerExe = "C:\Program Files\Derivative\TouchDesigner\bin\TouchDesigner.exe"
}
if (-not (Test-Path -LiteralPath $PlayerExe)) {
  throw "TouchPlayer.exe was not found."
}

function Get-ScreensLeftToRight {
  Add-Type -AssemblyName System.Windows.Forms
  return @([System.Windows.Forms.Screen]::AllScreens | Sort-Object { $_.Bounds.X }, { $_.Bounds.Y })
}

function Install-TouchPlayerStartup {
  param([int]$DisplayIndex, [string]$Project, [string]$ScriptPath)
  $powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$ScriptPath`" -Display $DisplayIndex -ToePath `"$Project`""
  $action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $trigger.Delay = "PT20S"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName "Handoff TouchPlayer" -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
  Write-Host "At the next logon of $env:USERNAME, TouchPlayer opens on display $DisplayIndex and the web UI opens fullscreen on display $BrowserDisplay."
}

if ($InstallStartup) {
  Install-TouchPlayerStartup -DisplayIndex $Display -Project $ToePath -ScriptPath $PSCommandPath
  return
}

if (-not ("HandoffWindow" -as [type])) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class HandoffWindow {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
}
"@
}

function Get-LargestWindow {
  param([int[]]$ProcessId)
  $script:best = [IntPtr]::Zero
  $script:bestArea = 0
  $callback = [HandoffWindow+EnumProc]{
    param($hWnd, $lParam)
    $windowPid = [uint32]0
    [void][HandoffWindow]::GetWindowThreadProcessId($hWnd, [ref]$windowPid)
    if ($ProcessId -notcontains [int]$windowPid) { return $true }
    if (-not [HandoffWindow]::IsWindowVisible($hWnd)) { return $true }
    $rect = New-Object HandoffWindow+RECT
    [void][HandoffWindow]::GetWindowRect($hWnd, [ref]$rect)
    $area = [Math]::Max(0, $rect.Right - $rect.Left) * [Math]::Max(0, $rect.Bottom - $rect.Top)
    if ($area -gt $script:bestArea) {
      $script:bestArea = $area
      $script:best = $hWnd
    }
    return $true
  }
  [void][HandoffWindow]::EnumWindows($callback, [IntPtr]::Zero)
  return $script:best
}

function Move-WindowToScreen {
  param([IntPtr]$Window, $Bounds)
  [void][HandoffWindow]::ShowWindow($Window, 9)
  [void][HandoffWindow]::SetWindowPos($Window, [IntPtr]::Zero, $Bounds.X, $Bounds.Y, $Bounds.Width, $Bounds.Height, 0x0040)
}

$screens = Get-ScreensLeftToRight
foreach ($index in @($Display, $BrowserDisplay)) {
  if ($index -lt 1 -or $index -gt $screens.Count) {
    throw "Display $index is not available. This machine has $($screens.Count) display(s), numbered left to right."
  }
}
$bounds = $screens[$Display - 1].Bounds
$browserBounds = $screens[$BrowserDisplay - 1].Bounds
Write-Host ("TouchPlayer display {0}: {1}x{2} at {3},{4}" -f $Display, $bounds.Width, $bounds.Height, $bounds.X, $bounds.Y)
Write-Host ("Web UI display {0}: {1}x{2} at {3},{4}" -f $BrowserDisplay, $browserBounds.Width, $browserBounds.Height, $browserBounds.X, $browserBounds.Y)
Write-Host "Starting $PlayerExe"
# TouchPlayer is already perform-only and rejects -perform. Full TouchDesigner needs it.
$launchArgs = @($ToePath)
if ((Split-Path -Leaf $PlayerExe) -eq "TouchDesigner.exe") {
  $launchArgs += "-perform"
}
$proc = Start-Process -FilePath $PlayerExe -ArgumentList $launchArgs -PassThru

$hwnd = [IntPtr]::Zero
foreach ($try in 1..40) {
  $proc.Refresh()
  if ($proc.HasExited) { throw "TouchPlayer exited before its window opened." }
  $hwnd = Get-LargestWindow -ProcessId $proc.Id
  if ($hwnd -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 500
}
if ($hwnd -eq [IntPtr]::Zero) {
  throw "TouchPlayer started, but no window appeared to move onto display $Display."
}

Move-WindowToScreen -Window $hwnd -Bounds $bounds
Write-Host "TouchPlayer is on display $Display."

$browserCandidates = @(
  "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
)
$browserExe = $browserCandidates | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $browserExe) { throw "Microsoft Edge or Google Chrome was not found." }

$kioskProfile = Join-Path $env:LOCALAPPDATA "HandoffKiosk"
New-Item -ItemType Directory -Force -Path $kioskProfile | Out-Null
Write-Host "Starting $browserExe $UiUrl"
Start-Process -FilePath $browserExe -ArgumentList @(
  "--user-data-dir=$kioskProfile",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-session-crashed-bubble",
  "--kiosk",
  $UiUrl,
  "--window-position=$($browserBounds.X),$($browserBounds.Y)",
  "--window-size=$($browserBounds.Width),$($browserBounds.Height)"
) | Out-Null

$browserWindow = [IntPtr]::Zero
foreach ($try in 1..40) {
  $browserIds = @(
    Get-CimInstance Win32_Process -Filter "Name = 'msedge.exe' OR Name = 'chrome.exe'" |
      Where-Object { $_.CommandLine -like "*HandoffKiosk*" } |
      ForEach-Object { [int]$_.ProcessId }
  )
  if ($browserIds.Count -gt 0) {
    $browserWindow = Get-LargestWindow -ProcessId $browserIds
    if ($browserWindow -ne [IntPtr]::Zero) { break }
  }
  Start-Sleep -Milliseconds 500
}
if ($browserWindow -eq [IntPtr]::Zero) {
  throw "The browser started, but no window appeared to move onto display $BrowserDisplay."
}
Move-WindowToScreen -Window $browserWindow -Bounds $browserBounds
Write-Host "Web UI is fullscreen on display $BrowserDisplay."
