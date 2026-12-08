@echo off
rem Installs or updates Handoff. Extra options are passed through, e.g.:
rem   Install.cmd -RestartShow
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0install.ps1" %*
