HANDOFF - INSTALL / UPDATE
==========================

Works offline on a fresh Windows 11. Nothing else needs installing first
(Node.js, pnpm and the service wrapper are bundled), except TouchDesigner /
TouchPlayer from Derivative if this PC runs the show.

Install or update
-----------------
1. Copy the zip to the PC and extract it (right-click > Extract All). Do not
   run the installer from inside the zip.
2. Double-click Install.cmd and accept the Windows administrator prompt.
   Updating uses exactly the same steps. To also restart the show now:
       Install.cmd -RestartShow

What it does
------------
- Removes the old "Handoff TD Server" service if one exists and finds its
  database automatically (or pass -ImportDb "C:\path\Handoff.db").
- Installs the program to  C:\Program Files\Handoff
- Keeps data outside the program folder, so updates never touch it:
      C:\ProgramData\Handoff\data\Handoff.db   database
      C:\ProgramData\Handoff\config.json       port, timezone, admin PIN, project path
      C:\ProgramData\Handoff\backups\          database backup before each update
      C:\ProgramData\Handoff\logs\             service and install logs
- Registers the "Handoff Server" Windows service (starts at boot, restarts on
  failure) and opens TCP port 8787 on Private/Domain networks.
- Registers the "Handoff TouchPlayer" task so the show starts when the
  signed-in user logs on.
- Checks the web UI answers. If an update fails, it puts the previous version back.

Settings
--------
Edit C:\ProgramData\Handoff\config.json, then run Install.cmd again.
  port, host, timezone (e.g. "America/New_York"), oscHost, oscPort,
  adminPin (4+ characters, only used if no PIN is set yet),
  uiUrl (page shown on the kiosk screen), toePath (TouchDesigner project),
  playerExe (optional: pin a specific TouchPlayer.exe).

TouchPlayer version
-------------------
At every launch the newest TouchDesigner install under
C:\Program Files\Derivative is used (e.g. TouchDesigner.2025.33230 over older
versions), so installing a newer TouchDesigner is picked up at the next start.
To stay on one version, set "playerExe" in config.json.

Day to day
----------
- Web UI:  http://<this PC's IP>:8787/
- Service: services.msc > "Handoff Server"
- Logs:    C:\ProgramData\Handoff\logs

Unattended boot
---------------
The show runs at user logon, so set the PC to sign in automatically
(netplwiz, or Sysinternals Autologon) and turn off sleep.

Remove
------
Uninstall.cmd removes the program but keeps the database.
Uninstall.cmd -RemoveData deletes everything.
