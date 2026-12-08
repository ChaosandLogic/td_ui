# Install everything this repo needs to run on Windows:
#   Node.js 22 (64-bit), pnpm 9.15.0, and the workspace packages.
# TouchPlayer is a separate Derivative install; this script only checks for it.
#
# Run from PowerShell. Installing Node needs an elevated window:
#   .\scripts\install-dependencies.ps1

$ErrorActionPreference = "Stop"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$PnpmVersion = "9.15.0"
$MinNodeMajor = 20

function Test-IsAdmin {
  $principal = New-Object Security.Principal.WindowsPrincipal(
    [Security.Principal.WindowsIdentity]::GetCurrent()
  )
  return $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Add-DirToPath {
  param([string]$Dir)
  if ($Dir -and (Test-Path -LiteralPath $Dir) -and ($env:PATH -notlike "*$Dir*")) {
    $env:PATH = "$Dir;$env:PATH"
  }
}

function Get-NodeDir {
  $dirs = New-Object System.Collections.Generic.List[string]
  foreach ($root in @($env:ProgramW6432, ${env:ProgramFiles}, "C:\Program Files")) {
    if ($root) { $dirs.Add((Join-Path $root "nodejs")) }
  }
  try {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey(
      [Microsoft.Win32.RegistryHive]::LocalMachine,
      [Microsoft.Win32.RegistryView]::Registry64
    )
    $key = $base.OpenSubKey("SOFTWARE\Node.js")
    if ($key) {
      $install = [string]$key.GetValue("InstallPath")
      if ($install) { $dirs.Insert(0, $install.TrimEnd("\")) }
    }
  } catch {}

  $seen = @{}
  foreach ($dir in $dirs) {
    if (-not $dir -or $seen[$dir]) { continue }
    $seen[$dir] = $true
    $node = Join-Path $dir "node.exe"
    if (Test-Path -LiteralPath $node -ErrorAction SilentlyContinue) { return $dir }
  }
  return $null
}

function Install-Node {
  if (-not (Test-IsAdmin)) {
    throw "Node.js is not installed. Re-run this script from an elevated PowerShell window so it can install Node.js."
  }
  $winget = Get-Command winget.exe -ErrorAction SilentlyContinue
  if (-not $winget) {
    throw "winget is not available. Install Node.js 22 from https://nodejs.org and run this script again."
  }
  # Pinned to 22: better-sqlite3 is native and other majors may have no prebuilt binary.
  Write-Host "Installing Node.js 22..."
  & $winget.Source install --id OpenJS.NodeJS.22 -e --accept-source-agreements --accept-package-agreements
  # winget returns a non-zero code when the package is already installed.
  if ($LASTEXITCODE -ne 0 -and $LASTEXITCODE -ne -1978335189) {
    throw "winget exited with code $LASTEXITCODE"
  }
}

Write-Host "Repo: $Root"

$nodeDir = Get-NodeDir
if (-not $nodeDir) {
  Install-Node
  $nodeDir = Get-NodeDir
}
if (-not $nodeDir) {
  throw "Node.js was installed but node.exe is still not in C:\Program Files\nodejs. Open a new PowerShell window and run this script again."
}
Add-DirToPath $nodeDir

$nodeExe = Join-Path $nodeDir "node.exe"
$major = [int](& $nodeExe -p "process.versions.node.split('.')[0]")
Write-Host "Node $(& $nodeExe -p process.versions.node) at $nodeExe"
if ($major -lt $MinNodeMajor) {
  throw "Node.js $MinNodeMajor or newer is required. Found major version $major."
}

$corepack = Join-Path $nodeDir "corepack.cmd"
if (-not (Test-Path -LiteralPath $corepack)) {
  throw "corepack.cmd is missing from $nodeDir. Reinstall Node.js 22."
}

Write-Host "Activating pnpm $PnpmVersion..."
& $corepack enable
if ($LASTEXITCODE -ne 0) { throw "corepack enable exited with code $LASTEXITCODE" }
& $corepack prepare "pnpm@$PnpmVersion" --activate
if ($LASTEXITCODE -ne 0) { throw "corepack prepare exited with code $LASTEXITCODE" }

$pnpm = Join-Path $nodeDir "pnpm.cmd"
if (-not (Test-Path -LiteralPath $pnpm)) {
  $pnpmCmd = Get-Command pnpm.cmd -ErrorAction SilentlyContinue
  if ($pnpmCmd) { $pnpm = $pnpmCmd.Source }
}
if (-not $pnpm -or -not (Test-Path -LiteralPath $pnpm)) {
  throw "pnpm $PnpmVersion was not activated."
}
Write-Host "pnpm $(& $pnpm --version) at $pnpm"

Write-Host "Installing workspace packages..."
Push-Location $Root
try {
  & $pnpm install
  if ($LASTEXITCODE -ne 0) { throw "pnpm install exited with code $LASTEXITCODE" }
} finally {
  Pop-Location
}

$player = "C:\Program Files\Derivative\TouchDesigner\bin\TouchPlayer.exe"
$designer = "C:\Program Files\Derivative\TouchDesigner\bin\TouchDesigner.exe"
if (Test-Path -LiteralPath $player) {
  Write-Host "TouchPlayer: $player"
} elseif (Test-Path -LiteralPath $designer) {
  Write-Host "TouchDesigner: $designer (TouchPlayer.exe was not found; launch-touchplayer.ps1 will use this)"
} else {
  Write-Host "TouchPlayer is not installed. Install TouchDesigner, then run touchdesigner\scripts\launch-touchplayer.ps1."
}

Write-Host "Dependencies installed."
