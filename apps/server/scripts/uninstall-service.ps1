# Uninstall the Handoff Windows service.
# Run elevated:
#   .\apps\server\scripts\uninstall-service.ps1

$ErrorActionPreference = "Stop"
$ServerDir = Resolve-Path (Join-Path $PSScriptRoot "..")
$Entry = Join-Path $ServerDir "dist\index.js"

$ServiceScript = Join-Path $env:TEMP "Handoff-service-uninstall.js"
@"
const Service = require('node-windows').Service;
const svc = new Service({
  name: 'Handoff TD Server',
  script: $($Entry | ConvertTo-Json)
});
svc.on('uninstall', () => console.log('Uninstalled'));
svc.uninstall();
"@ | Set-Content -Path $ServiceScript -Encoding UTF8

Push-Location $ServerDir
npm install node-windows --no-save
node $ServiceScript
Pop-Location
