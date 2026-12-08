@echo off
rem Removes Handoff but keeps the database. Add -RemoveData to delete that too.
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall.ps1" %*
