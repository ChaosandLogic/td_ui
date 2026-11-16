# Launch a TouchDesigner / TouchPlayer project for permanent installs.
# Edit $ToePath and $PlayerExe to match the machine.

param(
  [string]$ToePath = "C:\Shows\MyShow\show.toe",
  [string]$PlayerExe = "C:\Program Files\Derivative\TouchDesigner\bin\TouchPlayer.exe"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path $PlayerExe)) {
  # Fall back to full TouchDesigner if TouchPlayer is not installed
  $PlayerExe = "C:\Program Files\Derivative\TouchDesigner\bin\TouchDesigner.exe"
}

if (-not (Test-Path $ToePath)) {
  Write-Error "Project not found: $ToePath"
}

Write-Host "Starting $PlayerExe $ToePath"
Start-Process -FilePath $PlayerExe -ArgumentList "`"$ToePath`"", "-perform" -WindowStyle Minimized
