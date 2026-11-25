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
  # 32-bit PowerShell sets ProgramFiles to "Program Files (x86)", which hides
  # the 64-bit Node install. Elevated windows also have a different user profile.
  $dirs = New-Object System.Collections.Generic.List[string]
  foreach ($root in @($env:ProgramW6432, ${env:ProgramFiles}, 'C:\Program Files')) {
    if ($root) { $dirs.Add((Join-Path $root 'nodejs')) }
  }
  try {
    $base = [Microsoft.Win32.RegistryKey]::OpenBaseKey(
      [Microsoft.Win32.RegistryHive]::LocalMachine,
      [Microsoft.Win32.RegistryView]::Registry64
    )
    $key = $base.OpenSubKey('SOFTWARE\Node.js')
    if ($key) {
      $install = [string]$key.GetValue('InstallPath')
      if ($install) { $dirs.Add($install.TrimEnd('\')) }
    }
  } catch {}
  if ($env:APPDATA) { $dirs.Add((Join-Path $env:APPDATA 'npm')) }
  if ($env:LOCALAPPDATA) { $dirs.Add((Join-Path $env:LOCALAPPDATA 'pnpm')) }
  try {
    Get-ChildItem -Path @(
      "$env:SystemDrive\Users\*\AppData\Roaming\npm\$Name.cmd",
      "$env:SystemDrive\Users\*\AppData\Local\pnpm\$Name.exe"
    ) -ErrorAction SilentlyContinue | ForEach-Object { $dirs.Add($_.DirectoryName) }
  } catch {}

  $seen = @{}
  foreach ($dir in $dirs) {
    if (-not $dir -or $seen[$dir]) { continue }
    $seen[$dir] = $true
    foreach ($file in @("$Name.cmd", "$Name.exe")) {
      $path = Join-Path $dir $file
      $exists = $false
      try { $exists = Test-Path -LiteralPath $path -ErrorAction SilentlyContinue } catch { $exists = $false }
      if ($exists) {
        if ($env:PATH -notlike "*$dir*") { $env:PATH = "$dir;$env:PATH" }
        return $path
      }
    }
  }

  if ($Name -eq 'pnpm') {
    $corepack = $null
    foreach ($root in @($env:ProgramW6432, 'C:\Program Files')) {
      $candidate = Join-Path $root 'nodejs\corepack.cmd'
      if (Test-Path -LiteralPath $candidate -ErrorAction SilentlyContinue) { $corepack = $candidate; break }
    }
    if ($corepack) {
      $wrapper = Join-Path $env:TEMP 'handoff-pnpm.cmd'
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
