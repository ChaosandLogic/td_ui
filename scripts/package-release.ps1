# Build an offline install bundle: dist-release\Handoff-<version>.zip
#
# Run on the dev machine (needs internet the first time, to cache Node and WinSW):
#   .\scripts\package-release.ps1
#
# The zip holds everything the show PC needs: a pinned portable node.exe, the
# server with production node_modules (including the native better-sqlite3
# build), the built web UI, the WinSW service wrapper, the TouchDesigner files,
# and install.ps1. The show PC needs no Node, pnpm, winget or internet.
#
# The bundled Node is the same version as the Node running this script, because
# better-sqlite3 is a native module compiled for that exact Node ABI.

param(
  [string]$Version,
  [string]$NodeVersion,
  [string]$Toe = "accenture-Glen.toe",
  [string]$OutDir,
  [switch]$SkipBuild,
  [switch]$SkipSmokeTest
)

$ErrorActionPreference = "Stop"
if (Get-Variable -Name PSNativeCommandUseErrorActionPreference -ErrorAction SilentlyContinue) {
  $PSNativeCommandUseErrorActionPreference = $false
}

$WinSwVersion = "2.12.0"
$WinSwUrl = "https://github.com/winsw/winsw/releases/download/v$WinSwVersion/WinSW-x64.exe"

$Root = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$Cache = Join-Path $Root ".release-cache"
if (-not $OutDir) { $OutDir = Join-Path $Root "dist-release" }
New-Item -ItemType Directory -Force -Path $Cache, $OutDir | Out-Null

function Invoke-Native {
  param([Parameter(Mandatory)][string]$File, [Parameter(ValueFromRemainingArguments)][string[]]$ArgList)
  & $File @ArgList
  if ($LASTEXITCODE -ne 0) { throw "$File $($ArgList -join ' ') exited with code $LASTEXITCODE" }
}

function Get-Download {
  param([string]$Url, [string]$Dest)
  if (Test-Path -LiteralPath $Dest) { return }
  Write-Host "Downloading $Url"
  $tmp = "$Dest.part"
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  Invoke-WebRequest -Uri $Url -OutFile $tmp -UseBasicParsing
  Move-Item -LiteralPath $tmp -Destination $Dest -Force
}

# --- versions -------------------------------------------------------------

if (-not $NodeVersion) { $NodeVersion = (& node -p "process.versions.node").Trim() }
$nodeArch = (& node -p "process.arch").Trim()
if ($nodeArch -ne "x64") { throw "Build on 64-bit Node (this is $nodeArch). The bundle ships node-win-x64." }
$localMajor = [int]((& node -p "process.versions.node.split('.')[0]").Trim())
if ([int]$NodeVersion.Split(".")[0] -ne $localMajor) {
  throw "Bundled Node $NodeVersion must be the same major as the Node used to build ($localMajor). better-sqlite3 is native."
}

if (-not $Version) {
  $Version = (Get-Content (Join-Path $Root "package.json") -Raw | ConvertFrom-Json).version
  $sha = ""
  try {
    $sha = (& git -C $Root rev-parse --short HEAD 2>$null).Trim()
    if ((& git -C $Root status --porcelain 2>$null)) { $sha += "-dirty" }
  } catch {}
  if ($sha) { $Version = "$Version-$sha" }
}
Write-Host "Packaging Handoff $Version with Node $NodeVersion"

# --- build ----------------------------------------------------------------

Push-Location $Root
try {
  if (-not $SkipBuild) {
    Invoke-Native pnpm.cmd install --frozen-lockfile
    Invoke-Native pnpm.cmd -r run build
  }
  foreach ($p in "apps\server\dist\index.js", "apps\web\dist\index.html", "packages\shared\dist\index.js") {
    if (-not (Test-Path (Join-Path $Root $p))) { throw "Missing build output: $p (run without -SkipBuild)" }
  }

  # --- stage ----------------------------------------------------------------

  $StageParent = Join-Path $OutDir "stage"
  $Stage = Join-Path $StageParent "Handoff-$Version"
  if (Test-Path $StageParent) { Remove-Item $StageParent -Recurse -Force }
  New-Item -ItemType Directory -Force -Path $Stage | Out-Null

  # Server with production dependencies only. The hoisted linker gives a flat,
  # junction-free node_modules that zips cleanly and keeps paths short.
  # pnpm can fail to create .bin shims on some Windows setups; they are not used
  # at runtime, so success is judged by the files that matter.
  $ServerOut = Join-Path $Stage "server"
  & pnpm.cmd --filter "@handoff/server" deploy --prod --config.node-linker=hoisted $ServerOut
  if ($LASTEXITCODE -ne 0) { Write-Warning "pnpm deploy exited with code $LASTEXITCODE; verifying output." }
  $global:LASTEXITCODE = 0
  foreach ($p in "dist\index.js",
                 "node_modules\better-sqlite3\build\Release\better_sqlite3.node",
                 "node_modules\@handoff\shared\dist\index.js") {
    if (-not (Test-Path (Join-Path $ServerOut $p))) { throw "pnpm deploy output is missing $p" }
  }
  Remove-Item (Join-Path $ServerOut "node_modules\.bin") -Recurse -Force -ErrorAction SilentlyContinue
  # The old node-windows service wrapper (and its logs) lives in dist\daemon on a
  # dev machine that ran install-service.ps1. It must not ship.
  Remove-Item (Join-Path $ServerOut "dist\daemon") -Recurse -Force -ErrorAction SilentlyContinue

  # Web UI
  $WebOut = Join-Path $Stage "web"
  New-Item -ItemType Directory -Force -Path $WebOut | Out-Null
  Copy-Item (Join-Path $Root "apps\web\dist") (Join-Path $WebOut "dist") -Recurse

  # Portable Node, checked against nodejs.org's published hashes.
  $nodeZip = Join-Path $Cache "node-v$NodeVersion-win-x64.zip"
  Get-Download "https://nodejs.org/dist/v$NodeVersion/node-v$NodeVersion-win-x64.zip" $nodeZip
  $sums = Join-Path $Cache "node-v$NodeVersion-SHASUMS256.txt"
  Get-Download "https://nodejs.org/dist/v$NodeVersion/SHASUMS256.txt" $sums
  $expected = (Select-String -Path $sums -Pattern ([regex]::Escape("node-v$NodeVersion-win-x64.zip") + '$')).Line.Split(" ")[0]
  $actual = (Get-FileHash $nodeZip -Algorithm SHA256).Hash
  if ($expected -and ($expected -ne $actual.ToLower())) {
    Remove-Item $nodeZip -Force
    throw "Node zip checksum mismatch. Deleted the cached download; run again."
  }
  $nodeExtract = Join-Path $Cache "node-v$NodeVersion-win-x64"
  if (-not (Test-Path $nodeExtract)) { Expand-Archive -LiteralPath $nodeZip -DestinationPath $Cache -Force }
  $RuntimeOut = Join-Path $Stage "runtime"
  New-Item -ItemType Directory -Force -Path $RuntimeOut | Out-Null
  Copy-Item (Join-Path $nodeExtract "node.exe") $RuntimeOut

  # better-sqlite3's .node links the Visual C++ runtime dynamically. A new
  # Windows 11 install does not have the redistributable, so ship the three
  # DLLs app-local next to node.exe (permitted by the VC++ redist terms).
  foreach ($dll in "vcruntime140.dll", "vcruntime140_1.dll", "msvcp140.dll") {
    $src = Join-Path $env:SystemRoot "System32\$dll"
    if (Test-Path $src) { Copy-Item $src $RuntimeOut }
    else { Write-Warning "$dll not found in System32; install the VC++ 2015-2022 x64 redistributable here and re-run." }
  }

  # WinSW service wrapper
  $winsw = Join-Path $Cache "WinSW-x64-$WinSwVersion.exe"
  Get-Download $WinSwUrl $winsw
  Write-Host "WinSW SHA256: $((Get-FileHash $winsw -Algorithm SHA256).Hash)"
  $ServiceOut = Join-Path $Stage "service"
  New-Item -ItemType Directory -Force -Path $ServiceOut | Out-Null
  Copy-Item $winsw (Join-Path $ServiceOut "HandoffService.exe")

  # TouchDesigner files: the chosen .toe, bridge, callbacks, scripts. No Backup\ or older versions.
  $tdSrc = Join-Path $Root "touchdesigner"
  $tdOut = Join-Path $Stage "touchdesigner"
  New-Item -ItemType Directory -Force -Path $tdOut | Out-Null
  if (-not (Test-Path (Join-Path $tdSrc $Toe))) { throw "TouchDesigner project not found: touchdesigner\$Toe" }
  foreach ($f in $Toe, "HandoffBridgeExt.py", "HandoffBridge_template.tox", "README.md") {
    $p = Join-Path $tdSrc $f
    if (Test-Path $p) { Copy-Item $p $tdOut }
  }
  foreach ($d in "callbacks", "scripts", "examples") {
    Copy-Item (Join-Path $tdSrc $d) (Join-Path $tdOut $d) -Recurse
  }

  # Installer
  Copy-Item (Join-Path $PSScriptRoot "release\*") $Stage -Recurse
  Set-Content -Path (Join-Path $Stage "VERSION") -Value $Version -Encoding ASCII
  @{
    version     = $Version
    node        = $NodeVersion
    toe         = $Toe
    builtAt     = (Get-Date).ToString("s")
    builtOn     = $env:COMPUTERNAME
  } | ConvertTo-Json | Set-Content -Path (Join-Path $Stage "release.json") -Encoding UTF8

  # --- smoke test with the bundled runtime -------------------------------------

  if (-not $SkipSmokeTest) {
    Write-Host "Smoke test with bundled node.exe..."
    $port = 18787
    $testData = Join-Path $StageParent "smoke-data"
    $env:PORT = "$port"; $env:HOST = "127.0.0.1"
    $env:DATA_DIR = $testData; $env:WEB_DIST = Join-Path $WebOut "dist"
    $proc = $null
    try {
      $errLog = Join-Path $StageParent "smoke.err.log"
      $proc = Start-Process -FilePath (Join-Path $RuntimeOut "node.exe") `
        -ArgumentList "`"$(Join-Path $ServerOut 'dist\index.js')`"" `
        -WorkingDirectory $ServerOut -PassThru -WindowStyle Hidden `
        -RedirectStandardOutput (Join-Path $StageParent "smoke.out.log") -RedirectStandardError $errLog
      $ok = $false
      foreach ($i in 1..20) {
        Start-Sleep -Milliseconds 500
        if ($proc.HasExited) { break }
        try {
          if ((Invoke-WebRequest "http://127.0.0.1:$port/" -UseBasicParsing -TimeoutSec 2).StatusCode -eq 200) { $ok = $true; break }
        } catch {}
      }
      if (-not $ok) {
        $log = if (Test-Path $errLog) { Get-Content $errLog -Raw } else { "" }
        throw "Smoke test failed: server did not answer on port $port. $log"
      }
      Write-Host "Smoke test passed."
    } finally {
      if ($proc -and -not $proc.HasExited) { Stop-Process -Id $proc.Id -Force }
      Remove-Item Env:PORT, Env:HOST, Env:DATA_DIR, Env:WEB_DIST -ErrorAction SilentlyContinue
      Start-Sleep -Milliseconds 300
      Remove-Item $testData -Recurse -Force -ErrorAction SilentlyContinue
    }
  }

  # --- zip --------------------------------------------------------------------

  # Write the entries by hand so names use forward slashes (the zip spec). Both
  # Compress-Archive and ZipFile.CreateFromDirectory on Windows PowerShell 5.1 write backslashes.
  Add-Type -AssemblyName System.IO.Compression
  Add-Type -AssemblyName System.IO.Compression.FileSystem
  $Zip = Join-Path $OutDir "Handoff-$Version.zip"
  if (Test-Path $Zip) { Remove-Item $Zip -Force }
  $zipStream = [IO.File]::Open($Zip, [IO.FileMode]::Create)
  $archive = New-Object IO.Compression.ZipArchive($zipStream, [IO.Compression.ZipArchiveMode]::Create)
  try {
    $prefixLen = $StageParent.TrimEnd("\").Length + 1
    foreach ($file in Get-ChildItem -LiteralPath $Stage -Recurse -File -Force) {
      $entryName = $file.FullName.Substring($prefixLen).Replace("\", "/")
      $entry = $archive.CreateEntry($entryName, [IO.Compression.CompressionLevel]::Optimal)
      $entry.LastWriteTime = $file.LastWriteTime
      $in = [IO.File]::OpenRead($file.FullName)
      $out = $entry.Open()
      try { $in.CopyTo($out) } finally { $out.Dispose(); $in.Dispose() }
    }
  } finally {
    $archive.Dispose()
    $zipStream.Dispose()
  }
  $hash = (Get-FileHash $Zip -Algorithm SHA256).Hash
  "$hash  Handoff-$Version.zip" | Set-Content -Path "$Zip.sha256" -Encoding ASCII
  Remove-Item $StageParent -Recurse -Force

  Write-Host ""
  Write-Host ("Created {0} ({1:N1} MB)" -f $Zip, ((Get-Item $Zip).Length / 1MB))
  Write-Host "SHA256 $hash"
  Write-Host "Copy it to the show PC, extract, and double-click Install.cmd."
} finally {
  Pop-Location
}
