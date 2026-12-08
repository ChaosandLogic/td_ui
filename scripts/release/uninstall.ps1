# Remove Handoff from this PC. Run through Uninstall.cmd.
# The database and settings in C:\ProgramData\Handoff are kept unless you pass -RemoveData.

[CmdletBinding()]
param(
  [string]$InstallRoot,
  [string]$DataRoot,
  [switch]$RemoveData,
  [switch]$NoPause
)

$ErrorActionPreference = "Stop"
$ProgFiles = if ($env:ProgramW6432) { $env:ProgramW6432 } else { $env:ProgramFiles }
if (-not $InstallRoot) { $InstallRoot = Join-Path $ProgFiles "Handoff" }
if (-not $DataRoot) { $DataRoot = Join-Path $env:ProgramData "Handoff" }

function Wait-AtEnd {
  if (-not $NoPause) { Write-Host ""; Write-Host "Press Enter to close."; [void](Read-Host) }
}

$p = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
  foreach ($key in $PSBoundParameters.Keys) {
    $value = $PSBoundParameters[$key]
    if ($value -is [switch]) { if ($value.IsPresent) { $argList += "-$key" } }
    else { $argList += "-$key"; $argList += "`"$value`"" }
  }
  try { Start-Process powershell.exe -ArgumentList $argList -Verb RunAs -Wait } catch { Write-Host "Elevation was cancelled."; Wait-AtEnd; exit 1 }
  exit 0
}

try {
  Write-Host "Stopping and removing the service..."
  foreach ($name in "HandoffTD") {
    $svc = Get-Service -Name $name -ErrorAction SilentlyContinue
    if ($svc) {
      if ($svc.Status -ne "Stopped") { & sc.exe stop $name | Out-Null; Start-Sleep -Seconds 3 }
      $wrapper = Join-Path $InstallRoot "service\HandoffService.exe"
      if (Test-Path $wrapper) { & $wrapper uninstall | Out-Null } else { & sc.exe delete $name | Out-Null }
    }
  }

  Write-Host "Removing firewall rule and logon task..."
  Get-NetFirewallRule -DisplayName "Handoff Server (TCP *)" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  Unregister-ScheduledTask -TaskName "Handoff TouchPlayer" -Confirm:$false -ErrorAction SilentlyContinue

  Write-Host "Removing $InstallRoot..."
  if (Test-Path $InstallRoot) { Remove-Item $InstallRoot -Recurse -Force }

  if ($RemoveData) {
    Write-Host "Removing $DataRoot..."
    if (Test-Path $DataRoot) { Remove-Item $DataRoot -Recurse -Force }
  } else {
    Write-Host "Kept $DataRoot (database, settings, backups). Use -RemoveData to delete it."
  }
  Write-Host "Done."
} catch {
  Write-Host "UNINSTALL FAILED: $($_.Exception.Message)" -ForegroundColor Red
  Wait-AtEnd
  exit 1
}
Wait-AtEnd
