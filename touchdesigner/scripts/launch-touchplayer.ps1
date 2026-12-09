# Start the show in TouchPlayer on the virtual display, and the web UI on the
# physical screen. $UiFullscreen defaults to on. Set it to $false for a normal
# window. TouchPlayer moves itself onto the primary monitor when the project
# opens, so the script keeps placing its window on the virtual display.
#
# Test now:
#   .\touchdesigner\scripts\launch-touchplayer.ps1
# Run at the next logon:
#   .\touchdesigner\scripts\launch-touchplayer.ps1 -InstallStartup

param(
  [string]$ToePath,
  # Empty = use the newest installed TouchPlayer (or "playerExe" from config.json).
  [string]$PlayerExe,
  [int]$Display = 0,
  [int]$BrowserDisplay = 0,
  [string]$UiUrl = "http://127.0.0.1:8787/",
  # A string, not [bool]: with -File every argument arrives as a string and a
  # [bool] parameter rejects it. Accepts 1/0, true/false, $true/$false, on/off.
  [Alias("UiFullscreen")][string]$UiFullscreenMode = "1",
  # How long to wait for the web UI to answer before opening the browser. The
  # "Handoff Server" service starts delayed-auto, which can be a couple of
  # minutes after boot, well after this logon task runs.
  [int]$ServerWaitSeconds = 300,
  [switch]$InstallStartup,
  [string]$StartupUser = $env:USERNAME
)

$ErrorActionPreference = "Stop"

$UiFullscreen = $UiFullscreenMode.Trim() -notmatch '^(0|false|\$false|no|off)$'

# Installed copies (scripts\release\install.ps1) keep machine settings here.
$ConfigPath = Join-Path $env:ProgramData "Handoff\config.json"
$Config = $null
if (Test-Path -LiteralPath $ConfigPath) {
  try { $Config = Get-Content -LiteralPath $ConfigPath -Raw | ConvertFrom-Json } catch {}
}
if (-not $PSBoundParameters.ContainsKey("UiUrl") -and $Config -and $Config.uiUrl) {
  $UiUrl = [string]$Config.uiUrl
}
if (-not $ToePath) {
  if ($Config -and $Config.toePath -and (Test-Path -LiteralPath $Config.toePath)) {
    $ToePath = [string]$Config.toePath
  } else {
    $ToePath = Join-Path $PSScriptRoot "..\accenture-Glen.toe"
  }
}
$ToePath = (Resolve-Path -LiteralPath $ToePath).Path

# Find the newest TouchDesigner install. Installs live side by side:
#   ...\Derivative\TouchDesigner.2025.33230   (versioned folder)
#   ...\Derivative\TouchDesigner              (unversioned; version is in the uninstall registry)
function Get-LatestTouchPlayer {
  $registry = @{}
  foreach ($key in "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*",
                   "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*") {
    Get-ItemProperty $key -ErrorAction SilentlyContinue |
      Where-Object { $_.DisplayName -match '^TouchDesigner' -and $_.InstallLocation -and $_.DisplayVersion } |
      ForEach-Object { $registry[([string]$_.InstallLocation).TrimEnd('\').ToLower()] = [string]$_.DisplayVersion }
  }
  $roots = @($env:ProgramW6432, $env:ProgramFiles, "C:\Program Files") |
    Where-Object { $_ } | Select-Object -Unique |
    ForEach-Object { Join-Path $_ "Derivative" } | Where-Object { Test-Path -LiteralPath $_ }
  $found = @()
  foreach ($root in $roots) {
    foreach ($dir in Get-ChildItem -LiteralPath $root -Directory -Filter "TouchDesigner*" -ErrorAction SilentlyContinue) {
      $exe = Join-Path $dir.FullName "bin\TouchPlayer.exe"
      if (-not (Test-Path -LiteralPath $exe)) { $exe = Join-Path $dir.FullName "bin\TouchDesigner.exe" }
      if (-not (Test-Path -LiteralPath $exe)) { continue }
      $text = $null
      if ($dir.Name -match '^TouchDesigner\.(\d+\.\d+)') { $text = $Matches[1] }
      elseif ($registry.ContainsKey($dir.FullName.TrimEnd('\').ToLower())) { $text = $registry[$dir.FullName.TrimEnd('\').ToLower()] }
      $ver = [version]"0.0"
      if ($text -and $text -match '^\d+\.\d+') { $ver = [version]$Matches[0] }
      $found += [pscustomobject]@{ Exe = $exe; Version = $ver; Text = $text; Dir = $dir.FullName }
    }
  }
  # Newest build wins. At equal version a real TouchPlayer beats TouchDesigner.exe.
  return $found | Sort-Object @{ Expression = { $_.Version }; Descending = $true },
                              @{ Expression = { [int]((Split-Path -Leaf $_.Exe) -eq "TouchPlayer.exe") }; Descending = $true } |
    Select-Object -First 1
}

if (-not $PlayerExe -and $Config -and $Config.playerExe) { $PlayerExe = [string]$Config.playerExe }
if ($PlayerExe) {
  if (-not (Test-Path -LiteralPath $PlayerExe)) { throw "Player not found: $PlayerExe" }
  Write-Host "Using configured player $PlayerExe"
} else {
  $latest = Get-LatestTouchPlayer
  if (-not $latest) { throw "TouchPlayer.exe was not found under C:\Program Files\Derivative." }
  $PlayerExe = $latest.Exe
  Write-Host ("Using newest TouchDesigner install: {0} (version {1})" -f $latest.Dir, $(if ($latest.Text) { $latest.Text } else { "unknown" }))
}

if (-not ("HandoffDisplay" -as [type])) {
  Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class HandoffDisplay {
  [DllImport("user32.dll", CharSet=CharSet.Unicode)]
  public static extern bool EnumDisplayDevices(string lpDevice, uint iDevNum, ref DISPLAY_DEVICE lpDisplayDevice, uint dwFlags);
  [StructLayout(LayoutKind.Sequential, CharSet=CharSet.Unicode)]
  public struct DISPLAY_DEVICE {
    public int cb;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=32)] public string DeviceName;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceString;
    public int StateFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceID;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst=128)] public string DeviceKey;
  }
}
"@
}

function Get-Screens {
  Add-Type -AssemblyName System.Windows.Forms
  $adapters = @{}
  $i = 0
  while ($true) {
    $dev = New-Object HandoffDisplay+DISPLAY_DEVICE
    $dev.cb = [Runtime.InteropServices.Marshal]::SizeOf($dev)
    if (-not [HandoffDisplay]::EnumDisplayDevices($null, $i, [ref]$dev, 0)) { break }
    $labels = @($dev.DeviceString, $dev.DeviceID)
    $m = 0
    while ($true) {
      $mon = New-Object HandoffDisplay+DISPLAY_DEVICE
      $mon.cb = [Runtime.InteropServices.Marshal]::SizeOf($mon)
      if (-not [HandoffDisplay]::EnumDisplayDevices($dev.DeviceName, $m, [ref]$mon, 0)) { break }
      $labels += $mon.DeviceString
      $labels += $mon.DeviceID
      $m++
    }
    $adapters[$dev.DeviceName] = ($labels -join " ")
    $i++
  }
  $friendlyByCode = @{}
  Get-CimInstance -Namespace root\wmi -ClassName WmiMonitorID -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.InstanceName -match 'DISPLAY\\([^\\]+)\\') {
      $friendly = -join ($_.UserFriendlyName | Where-Object { $_ -ne 0 } | ForEach-Object { [char]$_ })
      if ($friendly) { $friendlyByCode[$Matches[1].ToUpper()] = $friendly }
    }
  }
  Get-PnpDevice -Class Monitor -ErrorAction SilentlyContinue | ForEach-Object {
    if ($_.InstanceId -match 'DISPLAY\\([^\\]+)\\' -and $_.FriendlyName) {
      $friendlyByCode[$Matches[1].ToUpper()] = $_.FriendlyName
    }
  }
  $virtualPattern = "vdd|mtt|virtual|indirect|iddsample|usbmmid|parsec|spacedesk|dummy"
  return @(
    [System.Windows.Forms.Screen]::AllScreens | ForEach-Object {
      $adapter = [string]$adapters[$_.DeviceName]
      $friendly = ""
      if ($adapter -match 'MONITOR\\([^\\]+)\\') {
        $friendly = [string]$friendlyByCode[$Matches[1].ToUpper()]
      }
      $label = "$adapter $friendly"
      [PSCustomObject]@{
        Screen = $_
        Bounds = $_.Bounds
        Primary = $_.Primary
        Device = $_.DeviceName
        Adapter = $adapter
        Friendly = $friendly
        Virtual = [bool]($label -match $virtualPattern)
      }
    } | Sort-Object { $_.Bounds.X }, { $_.Bounds.Y }
  )
}

function Install-TouchPlayerStartup {
  param([int]$DisplayIndex, [string]$Project, [string]$ScriptPath, [bool]$Fullscreen, [string]$User)
  $powershell = Join-Path $env:SystemRoot "System32\WindowsPowerShell\v1.0\powershell.exe"
  # With -File, "$true" arrives as a string and a [bool] parameter rejects it. Use 1/0.
  $fullscreenValue = if ($Fullscreen) { '1' } else { '0' }
  $arguments = "-NoProfile -ExecutionPolicy Bypass -File `"$ScriptPath`" -ToePath `"$Project`" -UiFullscreen:$fullscreenValue"
  $action = New-ScheduledTaskAction -Execute $powershell -Argument $arguments
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $User
  $trigger.Delay = "PT20S"
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable
  $principal = New-ScheduledTaskPrincipal -UserId $User -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName "Handoff TouchPlayer" -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
  $uiMode = if ($Fullscreen) { "fullscreen" } else { "a window" }
  Write-Host "At the next logon of $User, TouchPlayer opens on the virtual display and the web UI opens $uiMode on the physical screen."
}

if ($InstallStartup) {
  Install-TouchPlayerStartup -DisplayIndex $Display -Project $ToePath -ScriptPath $PSCommandPath -Fullscreen $UiFullscreen -User $StartupUser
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
  [DllImport("user32.dll", EntryPoint="GetWindowLong")] public static extern int GetWindowLong(IntPtr hWnd, int nIndex);
  [DllImport("user32.dll", EntryPoint="SetWindowLong")] public static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);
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
  $style = [HandoffWindow]::GetWindowLong($Window, -16)
  $maximized = 0x01000000
  if (($style -band $maximized) -ne 0) {
    [void][HandoffWindow]::SetWindowLong($Window, -16, ($style -band (-bnot $maximized)))
  }
  [void][HandoffWindow]::ShowWindow($Window, 9)
  [void][HandoffWindow]::SetWindowPos($Window, [IntPtr]::Zero, $Bounds.X, $Bounds.Y, $Bounds.Width, $Bounds.Height, 0x0040)
}

function Get-PlayerProcessIds {
  param([int]$RootId)
  $all = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -match 'Touch(Player|Designer)\.exe' })
  $ids = @($RootId)
  $changed = $true
  while ($changed) {
    $changed = $false
    foreach ($procInfo in $all) {
      $procId = [int]$procInfo.ProcessId
      $parentId = [int]$procInfo.ParentProcessId
      if (($ids -contains $parentId) -and ($ids -notcontains $procId)) {
        $ids += $procId
        $changed = $true
      }
    }
  }
  return $ids
}

$screens = @(Get-Screens)
if ($screens.Count -eq 0) { throw "No displays were found." }
$n = 0
foreach ($screen in $screens) {
  $n++
  Write-Host ("Display {0}: {1} {2}x{3} at {4},{5} virtual={6} name='{7}'" -f $n, $screen.Device, $screen.Bounds.Width, $screen.Bounds.Height, $screen.Bounds.X, $screen.Bounds.Y, $screen.Virtual, $screen.Friendly)
}

$playerScreen = $screens | Where-Object { $_.Virtual } | Select-Object -First 1
if (-not $playerScreen -and $Display -ge 1) {
  if ($Display -gt $screens.Count) { throw "Display $Display does not exist." }
  $playerScreen = $screens[$Display - 1]
}
if (-not $playerScreen) { $playerScreen = $screens | Where-Object { -not $_.Primary } | Select-Object -First 1 }
if (-not $playerScreen) { $playerScreen = $screens[0] }
$browserScreen = $null
if ($BrowserDisplay -ge 1) {
  if ($BrowserDisplay -gt $screens.Count) { throw "Display $BrowserDisplay does not exist." }
  $browserScreen = $screens[$BrowserDisplay - 1]
} else {
  $browserScreen = $screens | Where-Object { -not $_.Virtual -and $_.Primary } | Select-Object -First 1
  if (-not $browserScreen) { $browserScreen = $screens | Where-Object { -not $_.Virtual } | Select-Object -First 1 }
  if (-not $browserScreen) { $browserScreen = $screens[0] }
}
$bounds = $playerScreen.Bounds
$browserBounds = $browserScreen.Bounds
Write-Host ("TouchPlayer target: {0} {1}x{2} at {3},{4}" -f $playerScreen.Device, $bounds.Width, $bounds.Height, $bounds.X, $bounds.Y)
Write-Host ("Web UI target: {0} {1}x{2} at {3},{4}" -f $browserScreen.Device, $browserBounds.Width, $browserBounds.Height, $browserBounds.X, $browserBounds.Y)
Write-Host "Starting $PlayerExe"
# TouchPlayer is already perform-only and rejects -perform. Full TouchDesigner needs it.
# Start-Process does not quote array items, and the installed path contains
# spaces (C:\Program Files\Handoff), so quote the project path ourselves.
$launchArgs = @("`"$ToePath`"")
if ((Split-Path -Leaf $PlayerExe) -eq "TouchDesigner.exe") {
  $launchArgs += "-perform"
}
$proc = Start-Process -FilePath $PlayerExe -ArgumentList $launchArgs -PassThru

$hwnd = [IntPtr]::Zero
foreach ($try in 1..60) {
  $ids = @(Get-PlayerProcessIds -RootId $proc.Id)
  $hwnd = Get-LargestWindow -ProcessId $ids
  if ($hwnd -ne [IntPtr]::Zero) { break }
  $alive = @($ids | Where-Object { Get-Process -Id $_ -ErrorAction SilentlyContinue })
  if ($alive.Count -eq 0) { throw "TouchPlayer exited before its window opened." }
  Start-Sleep -Milliseconds 500
}
if ($hwnd -eq [IntPtr]::Zero) {
  throw "TouchPlayer started, but no window appeared to move onto the virtual display."
}

function Pin-PlayerWindow {
  param($Process, $Bounds, [int]$Seconds)
  $deadline = (Get-Date).AddSeconds($Seconds)
  do {
    $ids = @(Get-PlayerProcessIds -RootId $Process.Id)
    $window = Get-LargestWindow -ProcessId $ids
    if ($window -ne [IntPtr]::Zero) {
      $rect = New-Object HandoffWindow+RECT
      [void][HandoffWindow]::GetWindowRect($window, [ref]$rect)
      $width = $rect.Right - $rect.Left
      $height = $rect.Bottom - $rect.Top
      $centerX = $rect.Left + ($width / 2)
      $centerY = $rect.Top + ($height / 2)
      $onTarget = ($centerX -ge $Bounds.X -and $centerX -lt ($Bounds.X + $Bounds.Width) -and $centerY -ge $Bounds.Y -and $centerY -lt ($Bounds.Y + $Bounds.Height))
      if ($width -ge 640 -and $height -ge 480 -and -not $onTarget) {
        Move-WindowToScreen -Window $window -Bounds $Bounds
      }
    }
    Start-Sleep -Milliseconds 400
  } while ((Get-Date) -lt $deadline)
}

Pin-PlayerWindow -Process $proc -Bounds $bounds -Seconds 8
Write-Host "TouchPlayer is being held on $($playerScreen.Device)."

# Do not open the browser until the web UI answers. The service can still be
# starting at logon, and a browser that loads first shows a "can't be reached"
# page and never retries. TouchPlayer is already running and does not need the
# server to start, so only the browser waits. The player window keeps being held
# on its screen while we wait, because the project moves it after it loads.
function Test-WebUi {
  param([string]$Url)
  try {
    $response = Invoke-WebRequest -Uri $Url -UseBasicParsing -TimeoutSec 3 -ErrorAction Stop
    return ($response.StatusCode -ge 200 -and $response.StatusCode -lt 400)
  } catch {
    return $false
  }
}

$webUiUp = Test-WebUi -Url $UiUrl
if (-not $webUiUp) {
  Write-Host "Waiting up to $ServerWaitSeconds s for the web UI at $UiUrl ..."
  $waitStart = Get-Date
  $waitDeadline = $waitStart.AddSeconds($ServerWaitSeconds)
  while (-not $webUiUp -and (Get-Date) -lt $waitDeadline) {
    Pin-PlayerWindow -Process $proc -Bounds $bounds -Seconds 3
    $webUiUp = Test-WebUi -Url $UiUrl
  }
  if ($webUiUp) {
    Write-Host ("Web UI answered after {0:N0} s." -f ((Get-Date) - $waitStart).TotalSeconds)
  } else {
    $svc = Get-Service -Name "HandoffTD" -ErrorAction SilentlyContinue
    if (-not $svc) { $svc = Get-Service -DisplayName "Handoff Server" -ErrorAction SilentlyContinue }
    $svcState = if ($svc) { [string]$svc.Status } else { "not installed" }
    Write-Warning "The web UI did not answer within $ServerWaitSeconds s (Handoff Server service: $svcState). Opening the browser anyway; reload it once the server is up."
  }
} else {
  Write-Host "Web UI is already answering."
}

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
$browserArgs = @(
  "--user-data-dir=$kioskProfile",
  "--no-first-run",
  "--no-default-browser-check",
  "--disable-session-crashed-bubble"
)
if ($UiFullscreen) { $browserArgs += "--kiosk" }
$browserArgs += @(
  $UiUrl,
  "--window-position=$($browserBounds.X),$($browserBounds.Y)"
)
if ($UiFullscreen) {
  $browserArgs += "--window-size=$($browserBounds.Width),$($browserBounds.Height)"
} else {
  $windowWidth = [Math]::Min(1280, [int]$browserBounds.Width)
  $windowHeight = [Math]::Min(800, [int]$browserBounds.Height)
  $browserArgs += "--window-size=$windowWidth,$windowHeight"
}
Start-Process -FilePath $browserExe -ArgumentList $browserArgs | Out-Null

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
  throw "The browser started, but no window appeared on $($browserScreen.Device)."
}
if ($UiFullscreen) {
  Move-WindowToScreen -Window $browserWindow -Bounds $browserBounds
  Write-Host "Web UI is fullscreen on $($browserScreen.Device)."
} else {
  Write-Host "Web UI is open on $($browserScreen.Device)."
}
# The project applies its own monitor after the file loads, which puts TouchPlayer
# back on the primary screen. Keep correcting that for a while.
Pin-PlayerWindow -Process $proc -Bounds $bounds -Seconds 45
Write-Host "TouchPlayer held on $($playerScreen.Device) ($($playerScreen.Friendly))."
