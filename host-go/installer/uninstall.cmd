@echo off
rem DaryaGold Smart Copier - remove the local bridge.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0uninstall.ps1"
pause
