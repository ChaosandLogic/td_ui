# Install Handoff server as a Windows service using node-windows (npx).
# Run from an elevated PowerShell prompt:
#   .\apps\server\scripts\install-service.ps1

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..\..\..")
$ServerDir = Resolve-Path (Join-Path $PSScriptRoot "..")
$Node = (Get-Command node).Source
$Entry = Join-Path $ServerDir "dist\index.js"

Write-Host "Building shared, server and web..."
Push-Location $Root
pnpm --filter @handoff/shared build
pnpm --filter @handoff/server build
pnpm --filter @handoff/web build
Pop-Location
if (-not (Test-Path $Entry)) {
  throw "Server build did not produce $Entry"
}

$ServiceScript = Join-Path $env:TEMP "Handoff-service-install.js"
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

Push-Location $ServerDir
npm install node-windows --no-save
node $ServiceScript
Pop-Location

Write-Host "Done. Manage via services.msc — 'Handoff TD Server'."
