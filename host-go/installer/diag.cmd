@echo off
rem DaryaGold Smart Copier - diagnostic report (no secrets: the pairing key is shown only as its 9-character code).
rem Writes diag.txt on the Desktop, copies it to the clipboard, and copies the host logs to Desktop\dgsc-logs.
setlocal
chcp 65001 >nul
set "EXE=%LOCALAPPDATA%\DGSC\dgsc-host.exe"
if not exist "%EXE%" set "EXE=%~dp0dgsc-host.exe"
set "DESK="
for /f "usebackq delims=" %%D in (`powershell -NoProfile -Command "[Environment]::GetFolderPath('Desktop')"`) do set "DESK=%%D"
if "%DESK%"=="" set "DESK=%USERPROFILE%\Desktop"
"%EXE%" --diag > "%DESK%\diag.txt" 2>&1
echo exe used: %EXE%>> "%DESK%\diag.txt"
powershell -NoProfile -Command "Get-Content -Raw -Encoding UTF8 -LiteralPath (Join-Path $env:DESK 'diag.txt') | Set-Clipboard"
if not exist "%DESK%\dgsc-logs" mkdir "%DESK%\dgsc-logs"
copy /y "%LOCALAPPDATA%\DaryaGoldCopier\logs\host-*.log*" "%DESK%\dgsc-logs\" >nul 2>&1
echo.
echo Done. diag.txt is on your Desktop and in the clipboard (paste it with Ctrl+V).
echo The two log files are in the "dgsc-logs" folder on your Desktop.
echo Send diag.txt and the files host-master.log and host-slave.log.
echo.
pause
