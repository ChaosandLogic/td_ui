# Allow inbound TCP 5173 on the Ethernet address so the Vite UI is reachable at
# http://192.168.1.122:5173. Run from an elevated PowerShell prompt:
#   .\apps\web\scripts\open-port-5173.ps1

$ErrorActionPreference = "Stop"

$Name = "Handoff Web UI (192.168.1.122:5173)"
$Existing = Get-NetFirewallRule -DisplayName $Name -ErrorAction SilentlyContinue
if ($Existing) {
  Write-Host "Rule already exists: $Name"
  exit 0
}

New-NetFirewallRule `
  -DisplayName $Name `
  -Description "Allow inbound TCP 5173 on 192.168.1.122 for the Handoff web UI." `
  -Direction Inbound `
  -Action Allow `
  -Protocol TCP `
  -LocalPort 5173 `
  -LocalAddress 192.168.1.122 `
  -Profile Domain, Private `
  -Enabled True | Out-Null

Write-Host "Created firewall rule: $Name"
