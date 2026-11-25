# Start the show in TouchPlayer on one monitor, and optionally register it for logon.
# Displays are numbered left to right. On this machine:
#   1 = 1920x1080 at the left (primary)
#   2 = 1280x1024 to its right
# Change -Display to pick the other screen.
#
# Test now:
#   .\touchdesigner\scripts\launch-touchplayer.ps1 -Display 2
# Run at the next logon:
#   .\touchdesigner\scripts\launch-touchplayer.ps1 -InstallStartup -Display 2

param(
  [string]$ToePath,
  [string]$PlayerExe = "C:\Program Files\Derivative\TouchDesigner\bin\TouchPlayer.exe",
  [int]$Display = 2,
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
  Write-Host "TouchPlayer will open on display $DisplayIndex at the next logon of $env:USERNAME."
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
  param([int]$ProcessId)
  $script:best = [IntPtr]::Zero
  $script:bestArea = 0
  $callback = [HandoffWindow+EnumProc]{
    param($hWnd, $lParam)
    $windowPid = [uint32]0
    [void][HandoffWindow]::GetWindowThreadProcessId($hWnd, [ref]$windowPid)
    if ($windowPid -ne $ProcessId) { return $true }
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

$screens = Get-ScreensLeftToRight
if ($Display -lt 1 -or $Display -gt $screens.Count) {
  throw "Display $Display is not available. This machine has $($screens.Count) display(s), numbered left to right."
}
$screen = $screens[$Display - 1]
$bounds = $screen.Bounds
Write-Host ("Display {0}: {1}x{2} at {3},{4}" -f $Display, $bounds.Width, $bounds.Height, $bounds.X, $bounds.Y)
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

[void][HandoffWindow]::ShowWindow($hwnd, 9)
[void][HandoffWindow]::SetWindowPos($hwnd, [IntPtr]::Zero, $bounds.X, $bounds.Y, $bounds.Width, $bounds.Height, 0x0040)
Write-Host "TouchPlayer is on display $Display."
