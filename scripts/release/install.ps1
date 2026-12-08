# Install or update Handoff on this PC. Works offline. Run it through Install.cmd,
# or from PowerShell:  .\install.ps1
#
# Fresh install and update are the same command. It:
#   - removes the old node-windows service ("Handoff TD Server") if present
#   - copies the new version to  <InstallRoot>\app-<version>
#   - keeps the database and settings in <DataRoot>, outside the app folder
#   - backs the database up before every update
#   - registers the "HandoffTD" Windows service pointing at the new version
#   - opens the firewall port, registers the TouchPlayer logon task
#   - checks the server answers, and rolls back to the previous version if not
#
# Options:
#   -ImportDb <path>      copy this Handoff.db in (only when no database exists yet).
#                         The old install's database is found automatically.
#   -ShowUser <name>      account that runs TouchPlayer at logon (default: the signed-in user)
#   -SkipStartupTask      do not register the TouchPlayer logon task
#   -RestartShow          close TouchPlayer and the kiosk browser, then start them again
#   -AllNetworkProfiles   open the firewall port on Public networks too
#   -NoPause              do not wait for Enter at the end

[CmdletBinding()]
param(
  [string]$InstallRoot,
  [string]$DataRoot,
  [string]$ImportDb,
  [string]$ShowUser,
  [switch]$SkipStartupTask,
  [switch]$RestartShow,
  [switch]$AllNetworkProfiles,
  [switch]$NoPause
)

$ErrorActionPreference = "Stop"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$Bundle = $PSScriptRoot
$ServiceId = "HandoffTD"
$ServiceDisplay = "Handoff Server"
$LegacyDisplay = "Handoff TD Server"

$ProgFiles = if ($env:ProgramW6432) { $env:ProgramW6432 } else { $env:ProgramFiles }
if (-not $InstallRoot) { $InstallRoot = Join-Path $ProgFiles "Handoff" }
if (-not $DataRoot) { $DataRoot = Join-Path $env:ProgramData "Handoff" }

function Test-IsAdmin {
  $p = New-Object Security.Principal.WindowsPrincipal([Security.Principal.WindowsIdentity]::GetCurrent())
  return $p.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
}

function Wait-AtEnd {
  if (-not $NoPause) {
    Write-Host ""
    Write-Host "Press Enter to close."
    [void](Read-Host)
  }
}

# --- elevate -----------------------------------------------------------------

if (-not (Test-IsAdmin)) {
  # Work out who is signed in now, because the elevated window may be a different account.
  if (-not $ShowUser) {
    try { $ShowUser = [string](Get-CimInstance Win32_ComputerSystem).UserName } catch {}
    if (-not $ShowUser) { $ShowUser = "$env:USERDOMAIN\$env:USERNAME" }
  }
  Write-Host "Administrator rights are needed. Accept the Windows prompt..."
  $argList = @("-NoProfile", "-ExecutionPolicy", "Bypass", "-File", "`"$PSCommandPath`"")
  foreach ($key in $PSBoundParameters.Keys) {
    if ($key -eq "ShowUser") { continue }
    $value = $PSBoundParameters[$key]
    if ($value -is [switch]) { if ($value.IsPresent) { $argList += "-$key" } }
    else { $argList += "-$key"; $argList += "`"$value`"" }
  }
  $argList += "-ShowUser"; $argList += "`"$ShowUser`""
  try {
    Start-Process -FilePath "powershell.exe" -ArgumentList $argList -Verb RunAs -Wait
  } catch {
    Write-Host "Elevation was cancelled." -ForegroundColor Red
    Wait-AtEnd
    exit 1
  }
  exit 0
}

if (-not $ShowUser) {
  try { $ShowUser = [string](Get-CimInstance Win32_ComputerSystem).UserName } catch {}
  if (-not $ShowUser) { $ShowUser = "$env:USERDOMAIN\$env:USERNAME" }
}

# --- helpers -----------------------------------------------------------------

function Step { param([string]$Text) Write-Host ""; Write-Host "== $Text" -ForegroundColor Cyan }

function Copy-Tree {
  param([string]$From, [string]$To)
  New-Item -ItemType Directory -Force -Path $To | Out-Null
  & robocopy.exe $From $To /MIR /NFL /NDL /NJH /NJS /NP /R:3 /W:2 | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy $From -> $To failed (code $LASTEXITCODE). Close anything using those files and run again." }
  $global:LASTEXITCODE = 0
}

function Get-ServiceInfo {
  param([string]$Name)
  return Get-CimInstance Win32_Service -Filter "Name='$Name'" -ErrorAction SilentlyContinue
}

function Stop-ServiceWait {
  param([string]$Name)
  $svc = Get-Service -Name $Name -ErrorAction SilentlyContinue
  if (-not $svc) { return }
  if ($svc.Status -ne "Stopped") {
    & sc.exe stop $Name | Out-Null
    $deadline = (Get-Date).AddSeconds(30)
    while ((Get-Service -Name $Name).Status -ne "Stopped" -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  }
}

function Wait-ServiceGone {
  param([string]$Name)
  $deadline = (Get-Date).AddSeconds(30)
  while ((Get-Service -Name $Name -ErrorAction SilentlyContinue) -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 500 }
  if (Get-Service -Name $Name -ErrorAction SilentlyContinue) {
    throw "Service '$Name' is still marked for deletion. Close services.msc, then run again (a reboot clears it)."
  }
}

function Get-PortOwner {
  param([int]$Port)
  $conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if (-not $conn) { return $null }
  return Get-CimInstance Win32_Process -Filter "ProcessId=$($conn.OwningProcess)" -ErrorAction SilentlyContinue
}

function Write-ServiceXml {
  param([string]$AppDir, $Cfg)
  function X([string]$s) { return [Security.SecurityElement]::Escape($s) }
  $node = Join-Path $AppDir "runtime\node.exe"
  $entry = Join-Path $AppDir "server\dist\index.js"
  $vars = [ordered]@{
    NODE_ENV  = "production"
    PORT      = [string]$Cfg.port
    HOST      = [string]$Cfg.host
    TIMEZONE  = [string]$Cfg.timezone
    OSC_HOST  = [string]$Cfg.oscHost
    OSC_PORT  = [string]$Cfg.oscPort
    DATA_DIR  = Join-Path $DataRoot "data"
    WEB_DIST  = Join-Path $AppDir "web\dist"
  }
  if ($Cfg.adminPin) { $vars["ADMIN_PIN"] = [string]$Cfg.adminPin }
  $envXml = ($vars.GetEnumerator() | ForEach-Object { "  <env name=`"$(X $_.Key)`" value=`"$(X $_.Value)`"/>" }) -join "`r`n"
  $xml = @"
<service>
  <id>$ServiceId</id>
  <name>$ServiceDisplay</name>
  <description>Handoff TouchDesigner control server (web UI, scheduler, OSC bridge).</description>
  <executable>$(X $node)</executable>
  <arguments>"$(X $entry)"</arguments>
  <workingdirectory>$(X (Join-Path $AppDir "server"))</workingdirectory>
$envXml
  <logpath>$(X (Join-Path $DataRoot "logs"))</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>8</keepFiles>
  </log>
  <onfailure action="restart" delay="5 sec"/>
  <onfailure action="restart" delay="10 sec"/>
  <onfailure action="restart" delay="30 sec"/>
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>15 sec</stoptimeout>
</service>
"@
  Set-Content -LiteralPath (Join-Path $ServiceDir "HandoffService.xml") -Value $xml -Encoding UTF8
}

function Test-Health {
  param([int]$Port, [int]$Seconds = 40)
  $deadline = (Get-Date).AddSeconds($Seconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest "http://127.0.0.1:$Port/" -UseBasicParsing -TimeoutSec 3
      if ($r.StatusCode -eq 200) { return $true }
    } catch {}
    Start-Sleep -Seconds 1
  }
  return $false
}

# --- run ---------------------------------------------------------------------

New-Item -ItemType Directory -Force -Path (Join-Path $DataRoot "logs") | Out-Null
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$transcript = Join-Path $DataRoot "logs\install-$stamp.log"
try { Start-Transcript -Path $transcript | Out-Null } catch {}

$failed = $false
try {
  Step "Checking the bundle"
  $Version = (Get-Content (Join-Path $Bundle "VERSION") -Raw).Trim()
  $ReleaseInfo = Get-Content (Join-Path $Bundle "release.json") -Raw | ConvertFrom-Json
  foreach ($p in "runtime\node.exe", "server\dist\index.js", "web\dist\index.html", "service\HandoffService.exe") {
    if (-not (Test-Path (Join-Path $Bundle $p))) { throw "The bundle is incomplete: $p is missing. Extract the whole zip first (do not run from inside it)." }
  }
  if ($Bundle -like "$InstallRoot*") { throw "Run the installer from the extracted zip, not from $InstallRoot." }
  Write-Host "Installing Handoff $Version"

  # Files from a downloaded zip may carry a 'blocked' mark.
  Get-ChildItem -Path $Bundle -Recurse -File -Include *.exe, *.dll, *.node, *.ps1, *.cmd |
    Unblock-File -ErrorAction SilentlyContinue

  $bundledNode = Join-Path $Bundle "runtime\node.exe"
  Write-Host "Bundled Node $(& $bundledNode -p process.versions.node)"
  Push-Location (Join-Path $Bundle "server")
  try {
    & $bundledNode -e "const D=require('better-sqlite3'); new D(':memory:').close()" 2>&1 | Out-Null
    if ($LASTEXITCODE -ne 0) {
      throw "better-sqlite3 failed to load with the bundled Node. The Visual C++ runtime DLLs may be missing from runtime\. Rebuild the bundle on a PC that has them."
    }
  } finally { Pop-Location }

  $AppName = "app-$Version"
  $AppDir = Join-Path $InstallRoot $AppName
  $ServiceDir = Join-Path $InstallRoot "service"
  $TdDir = Join-Path $InstallRoot "touchdesigner"
  $DataDir = Join-Path $DataRoot "data"
  $BackupDir = Join-Path $DataRoot "backups"
  $ConfigPath = Join-Path $DataRoot "config.json"
  $CurrentFile = Join-Path $InstallRoot "current.txt"
  New-Item -ItemType Directory -Force -Path $InstallRoot, $DataDir, $BackupDir | Out-Null

  $PrevName = $null
  if (Test-Path $CurrentFile) { $PrevName = (Get-Content $CurrentFile -Raw).Trim() }

  Step "Finding the old install"
  $legacyDataDir = $null
  $legacy = @(Get-CimInstance Win32_Service | Where-Object { $_.Name -like "handofftdserver*" -or $_.DisplayName -eq $LegacyDisplay })
  foreach ($svc in $legacy) {
    # node-windows runs <repo>\apps\server\dist\daemon\<id>.exe
    $exe = ([string]$svc.PathName).Trim('"')
    if ($exe -match '^"?([^"]+?\.exe)') { $exe = $Matches[1] }
    $serverDir = Split-Path (Split-Path (Split-Path $exe))
    $candidate = Join-Path $serverDir "data\Handoff.db"
    Write-Host "Old service '$($svc.Name)' runs from $exe"
    if (Test-Path -LiteralPath $candidate) { $legacyDataDir = Split-Path $candidate }
  }
  if (-not $legacy) { Write-Host "No old node-windows service found." }

  if ($RestartShow) {
    Step "Closing the show"
    Get-Process TouchPlayer, TouchDesigner -ErrorAction SilentlyContinue | Stop-Process -Force
    Get-CimInstance Win32_Process -Filter "Name='msedge.exe' OR Name='chrome.exe'" |
      Where-Object { $_.CommandLine -like "*HandoffKiosk*" } |
      ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
  }

  Step "Stopping services"
  foreach ($svc in $legacy) {
    Write-Host "Stopping and removing old service $($svc.Name)"
    Stop-ServiceWait $svc.Name
    Get-Process -Name ($svc.Name -replace '\.exe$', '') -ErrorAction SilentlyContinue | Stop-Process -Force
    & sc.exe delete $svc.Name | Out-Null
  }
  Stop-ServiceWait $ServiceId
  foreach ($svc in $legacy) { Wait-ServiceGone $svc.Name }

  $dbPath = Join-Path $DataDir "Handoff.db"
  if (Test-Path -LiteralPath $dbPath) {
    Step "Backing up the database"
    $bk = Join-Path $BackupDir "Handoff-$stamp.db"
    Copy-Item -LiteralPath $dbPath -Destination $bk
    foreach ($ext in "-wal", "-shm") {
      if (Test-Path -LiteralPath "$dbPath$ext") { Copy-Item -LiteralPath "$dbPath$ext" -Destination "$bk$ext" }
    }
    Write-Host "Saved $bk"
    Get-ChildItem $BackupDir -Filter "Handoff-*.db" | Sort-Object LastWriteTime -Descending | Select-Object -Skip 10 |
      ForEach-Object { Remove-Item $_.FullName, "$($_.FullName)-wal", "$($_.FullName)-shm" -Force -ErrorAction SilentlyContinue }
  } else {
    $source = $null
    if ($ImportDb) {
      if (-not (Test-Path -LiteralPath $ImportDb)) { throw "-ImportDb file not found: $ImportDb" }
      $source = (Resolve-Path -LiteralPath $ImportDb).Path
    } elseif ($legacyDataDir) {
      $source = Join-Path $legacyDataDir "Handoff.db"
    } else {
      $found = Get-ChildItem -Path "$env:SystemDrive\Users\*\Handoff\apps\server\data\Handoff.db" -ErrorAction SilentlyContinue | Select-Object -First 1
      if ($found) { $source = $found.FullName }
    }
    if ($source) {
      Step "Importing the existing database"
      Write-Host "From $source"
      Copy-Item -LiteralPath $source -Destination $dbPath
      foreach ($ext in "-wal", "-shm") {
        if (Test-Path -LiteralPath "$source$ext") { Copy-Item -LiteralPath "$source$ext" -Destination "$dbPath$ext" }
      }
    } else {
      Write-Host "No existing database. A new one is created on first start."
    }
  }

  Step "Settings"
  $defaults = [ordered]@{
    port     = 8787
    host     = "0.0.0.0"
    timezone = "America/New_York"
    oscHost  = "127.0.0.1"
    oscPort  = 7000
    adminPin = ""
    uiUrl    = "http://127.0.0.1:8787/"
    toePath  = (Join-Path $TdDir $ReleaseInfo.toe)
  }
  if (Test-Path $ConfigPath) {
    $Cfg = Get-Content $ConfigPath -Raw | ConvertFrom-Json
    $added = $false
    foreach ($k in $defaults.Keys) {
      if ($Cfg.PSObject.Properties.Name -notcontains $k) { $Cfg | Add-Member -NotePropertyName $k -NotePropertyValue $defaults[$k]; $added = $true }
    }
    if ($added) { $Cfg | ConvertTo-Json | Set-Content -Path $ConfigPath -Encoding UTF8 }
    Write-Host "Using existing $ConfigPath"
  } else {
    $Cfg = [pscustomobject]$defaults
    $Cfg | ConvertTo-Json | Set-Content -Path $ConfigPath -Encoding UTF8
    Write-Host "Created $ConfigPath (edit it, then run Install.cmd again to apply)"
  }
  $Port = [int]$Cfg.port

  Step "Copying files to $InstallRoot"
  foreach ($d in "runtime", "server", "web") { Copy-Tree (Join-Path $Bundle $d) (Join-Path $AppDir $d) }

  # The service wrapper lives at a fixed path; only its XML changes per version.
  New-Item -ItemType Directory -Force -Path $ServiceDir | Out-Null
  if (Get-Service -Name $ServiceId -ErrorAction SilentlyContinue) {
    & (Join-Path $ServiceDir "HandoffService.exe") uninstall | Out-Null
    Wait-ServiceGone $ServiceId
  }
  Copy-Item (Join-Path $Bundle "service\HandoffService.exe") (Join-Path $ServiceDir "HandoffService.exe") -Force

  if (Test-Path $TdDir) {
    $tdBackup = Join-Path $BackupDir "touchdesigner-$stamp"
    Copy-Tree $TdDir $tdBackup
  }
  Copy-Tree (Join-Path $Bundle "touchdesigner") $TdDir

  Step "Firewall"
  $ruleName = "Handoff Server (TCP $Port)"
  Get-NetFirewallRule -DisplayName "Handoff Server (TCP *)" -ErrorAction SilentlyContinue | Remove-NetFirewallRule
  $profiles = if ($AllNetworkProfiles) { @("Any") } else { @("Domain", "Private") }
  New-NetFirewallRule -DisplayName $ruleName -Direction Inbound -Action Allow -Protocol TCP -LocalPort $Port `
    -Profile $profiles -Description "Handoff web UI and API" | Out-Null
  Write-Host "Allowed inbound TCP $Port on $($profiles -join ', ') networks."
  if (-not $AllNetworkProfiles) {
    $public = Get-NetConnectionProfile -ErrorAction SilentlyContinue | Where-Object { $_.NetworkCategory -eq "Public" }
    if ($public) {
      Write-Warning "A network is set to Public ($($public.Name)); other PCs cannot reach the UI on it. Set it to Private, or re-run with -AllNetworkProfiles."
    }
  }

  Step "Service"
  $owner = Get-PortOwner $Port
  if ($owner) {
    if ($owner.Name -eq "node.exe" -and $owner.CommandLine -match "(?i)handoff") {
      Write-Host "Port $Port is held by an old Handoff process (PID $($owner.ProcessId)); stopping it."
      Stop-Process -Id $owner.ProcessId -Force
      Start-Sleep -Seconds 1
    } else {
      throw "Port $Port is in use by $($owner.Name) (PID $($owner.ProcessId)). Stop it or change 'port' in $ConfigPath."
    }
  }

  function Register-AndStart {
    param([string]$Dir)
    Write-ServiceXml -AppDir $Dir -Cfg $Cfg
    $wrapper = Join-Path $ServiceDir "HandoffService.exe"
    if (-not (Get-Service -Name $ServiceId -ErrorAction SilentlyContinue)) {
      & $wrapper install | Out-Null
      if ($LASTEXITCODE -ne 0) { throw "Service install failed (code $LASTEXITCODE)." }
      & sc.exe config $ServiceId start= delayed-auto | Out-Null
    }
    try { Start-Service -Name $ServiceId } catch { Write-Warning "Service start: $($_.Exception.Message)" }
  }

  Register-AndStart $AppDir
  Step "Checking the server"
  if (Test-Health -Port $Port) {
    Write-Host "Server is answering on port $Port." -ForegroundColor Green
    Set-Content -Path $CurrentFile -Value $AppName -Encoding ASCII
  } else {
    $prevDir = if ($PrevName) { Join-Path $InstallRoot $PrevName } else { $null }
    if ($prevDir -and (Test-Path (Join-Path $prevDir "runtime\node.exe"))) {
      Write-Warning "The new version did not start. Rolling back to $PrevName."
      Stop-ServiceWait $ServiceId
      Register-AndStart $prevDir
      $back = Test-Health -Port $Port
      throw "Update to $Version failed; $(if ($back) { "rolled back to $PrevName and it is running" } else { "rollback also failed" }). Check $DataRoot\logs. Database backups are in $BackupDir."
    }
    throw "The server did not answer on port $Port. Check $DataRoot\logs."
  }

  # Keep this version and the one before it.
  Get-ChildItem $InstallRoot -Directory -Filter "app-*" |
    Where-Object { $_.Name -ne $AppName -and $_.Name -ne $PrevName } |
    ForEach-Object { Remove-Item $_.FullName -Recurse -Force -ErrorAction SilentlyContinue }

  if (-not $SkipStartupTask) {
    Step "TouchPlayer logon task"
    $launch = Join-Path $TdDir "scripts\launch-touchplayer.ps1"
    $toe = [string]$Cfg.toePath
    if (-not (Test-Path -LiteralPath $toe)) { $toe = Join-Path $TdDir $ReleaseInfo.toe }
    & $launch -InstallStartup -ToePath $toe -StartupUser $ShowUser
    if ($RestartShow) {
      Start-Sleep -Seconds 2
      Start-ScheduledTask -TaskName "Handoff TouchPlayer"
    }
  }

  Step "Done"
  Write-Host "Handoff $Version is running as the '$ServiceDisplay' service."
  $ips = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
    ForEach-Object { $_.IPAddress })
  Write-Host "Web UI:  http://localhost:$Port/"
  foreach ($ip in $ips) { Write-Host "         http://${ip}:$Port/" }
  Write-Host "Data:    $DataRoot"
  Write-Host "Log:     $transcript"
  if (-not (Get-ChildItem "$ProgFiles\Derivative\TouchDesigner*\bin\Touch*.exe" -ErrorAction SilentlyContinue |
      Where-Object { $_.Name -in "TouchPlayer.exe", "TouchDesigner.exe" })) {
    Write-Warning "TouchPlayer / TouchDesigner is not installed here. Install it from Derivative, then sign out and in (or run the 'Handoff TouchPlayer' task)."
  } elseif (-not $RestartShow -and -not $SkipStartupTask) {
    Write-Host "TouchPlayer picks up the new project at the next logon (or re-run with -RestartShow)."
  }
} catch {
  $failed = $true
  Write-Host ""
  Write-Host "INSTALL FAILED: $($_.Exception.Message)" -ForegroundColor Red
} finally {
  try { Stop-Transcript | Out-Null } catch {}
}

Wait-AtEnd
if ($failed) { exit 1 }
