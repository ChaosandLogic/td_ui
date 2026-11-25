# Install Handoff server as a Windows service using node-windows.
# Run from an elevated PowerShell prompt:
#   .\apps\server\scripts\install-service.ps1

$ErrorActionPreference = "Stop"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

function Wait-IfOwnWindow {
  # Explorer's "Run with PowerShell" closes the window as soon as the script ends.
  $cmd = [Environment]::CommandLine
  if ($cmd -like "*install-service.ps1*") {
    Write-Host ""
    Write-Host "Press Enter to close."
    [void](Read-Host)
  }
}

function Resolve-Tool {
  param([Parameter(Mandatory)][string]$Name)
  # An elevated window can have a different profile, so the user PATH and APPDATA
  # often do not point at the account that installed pnpm.
  $candidates = @(
    "$env:APPDATA\npm\$Name.cmd",
    "$env:LOCALAPPDATA\pnpm\$Name.cmd",
    "$env:LOCALAPPDATA\pnpm\$Name.exe",
    "$env:ProgramFiles\nodejs\$Name.cmd",
    "$env:ProgramFiles\nodejs\$Name.exe"
  )
  Get-ChildItem -Path @(
    "$env:SystemDrive\Users\*\AppData\Roaming\npm\$Name.cmd",
    "$env:SystemDrive\Users\*\AppData\Local\pnpm\$Name.exe"
  ) -ErrorAction SilentlyContinue | ForEach-Object { $candidates += $_.FullName }

  foreach ($path in $candidates) {
    if ($path -and (Test-Path -LiteralPath $path)) {
      $dir = Split-Path -Parent $path
      if ($env:PATH -notlike "*$dir*") { $env:PATH = "$dir;$env:PATH" }
      return $path
    }
  }

  if ($Name -eq "pnpm") {
    $corepack = "$env:ProgramFiles\nodejs\corepack.cmd"
    if (Test-Path -LiteralPath $corepack) {
      $wrapper = Join-Path $env:TEMP "handoff-pnpm.cmd"
      Set-Content -Path $wrapper -Encoding ASCII -Value "@echo off`r`n`"$corepack`" pnpm %*"
      return $wrapper
    }
  }

  throw "Could not find $Name. Install it, then open a new elevated PowerShell window."
}

function Invoke-Cmd {
  param(
    [Parameter(Mandatory)][string]$Command,
    [Parameter(ValueFromRemainingArguments)][string[]]$CmdArgs
  )
  & $Command @CmdArgs
  if ($LASTEXITCODE -ne 0) {
    throw "$Command exited with code $LASTEXITCODE"
  }
}

try {
  $principal = New-Object Security.Principal.WindowsPrincipal(
    [Security.Principal.WindowsIdentity]::GetCurrent()
  )
  if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw "Run this from an elevated PowerShell window: right-click PowerShell, then Run as administrator."
  }

  $Root = Resolve-Path (Join-Path $PSScriptRoot "..\..\..")
  $ServerDir = Resolve-Path (Join-Path $PSScriptRoot "..")
  $Entry = Join-Path $ServerDir "dist\index.js"

  $Pnpm = Resolve-Tool pnpm
  $Npm = Resolve-Tool npm

  Write-Host "Building shared, server and web..."
  Push-Location $Root
  try {
    # Call the .cmd shims. The .ps1 shims end with exit, which closes this window.
    Invoke-Cmd $Pnpm --filter @handoff/shared build
    Invoke-Cmd $Pnpm --filter @handoff/server build
    Invoke-Cmd $Pnpm --filter @handoff/web build
  } finally {
    Pop-Location
  }
  if (-not (Test-Path $Entry)) {
    throw "Server build did not produce $Entry"
  }

  # Install node-windows outside the repo. npm cannot install this package
  # from apps/server because that package.json uses pnpm's workspace: links.
  $ToolDir = Join-Path $env:TEMP "handoff-node-windows"
  if (Test-Path $ToolDir) { Remove-Item $ToolDir -Recurse -Force }
  New-Item -ItemType Directory -Path $ToolDir | Out-Null
  $ServiceScript = Join-Path $ToolDir "install.js"
  @"
const Service = require('node-windows').Service;
const svc = new Service({
  name: 'Handoff TD Server',
  description: 'Handoff TouchDesigner control server',
  script: $($Entry | ConvertTo-Json),
  nodeOptions: [],
  workingDirectory: $($ServerDir | ConvertTo-Json),
  env: [
    { name: 'PORT', value: '8787' },
    { name: 'HOST', value: '0.0.0.0' }
  ]
});
svc.on('install', () => { svc.start(); console.log('Installed and started'); });
svc.on('alreadyinstalled', () => console.log('Already installed'));
svc.install();
"@ | Set-Content -Path $ServiceScript -Encoding UTF8

  Push-Location $ToolDir
  try {
    Invoke-Cmd $Npm install node-windows --no-fund --no-audit
    Invoke-Cmd node $ServiceScript
  } finally {
    Pop-Location
  }

  Write-Host "Done. Manage via services.msc: 'Handoff TD Server'."
} catch {
  Write-Host $_.Exception.Message -ForegroundColor Red
  Wait-IfOwnWindow
  exit 1
}

Wait-IfOwnWindow
