# Uninstall the Handoff Windows service.
# Run elevated:
#   .\apps\server\scripts\uninstall-service.ps1

$ErrorActionPreference = "Stop"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$principal = New-Object Security.Principal.WindowsPrincipal(
  [Security.Principal.WindowsIdentity]::GetCurrent()
)
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
  throw "Run this from an elevated PowerShell window: right-click PowerShell, then Run as administrator."
}

$userNpm = Join-Path $env:APPDATA "npm"
if ($userNpm -and (Test-Path $userNpm) -and ($env:PATH -notlike "*${userNpm}*")) {
  $env:PATH = "$userNpm;$env:PATH"
}
$Npm = @(
  (Join-Path $userNpm "npm.cmd"),
  (Join-Path $env:ProgramFiles "nodejs\npm.cmd")
) | Where-Object { $_ -and (Test-Path -LiteralPath $_) } | Select-Object -First 1
if (-not $Npm) { throw "Could not find npm.cmd." }

$ServerDir = Resolve-Path (Join-Path $PSScriptRoot "..")
$Entry = Join-Path $ServerDir "dist\index.js"

# Install node-windows outside the repo. npm cannot install it from apps/server
# because that package.json uses pnpm's workspace: links.
$ToolDir = Join-Path $env:TEMP "handoff-node-windows"
if (Test-Path $ToolDir) { Remove-Item $ToolDir -Recurse -Force }
New-Item -ItemType Directory -Path $ToolDir | Out-Null
$ServiceScript = Join-Path $ToolDir "uninstall.js"
@"
const Service = require('node-windows').Service;
const svc = new Service({
  name: 'Handoff TD Server',
  script: $($Entry | ConvertTo-Json)
});
svc.on('uninstall', () => console.log('Uninstalled'));
svc.uninstall();
"@ | Set-Content -Path $ServiceScript -Encoding UTF8

Push-Location $ToolDir
try {
  & $Npm install node-windows --no-fund --no-audit
  if ($LASTEXITCODE -ne 0) { throw "npm exited with code $LASTEXITCODE" }
  & node $ServiceScript
  if ($LASTEXITCODE -ne 0) { throw "node exited with code $LASTEXITCODE" }
} finally {
  Pop-Location
}
