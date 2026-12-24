# Removes the registry entries and %LOCALAPPDATA%\DGSC (exe, manifests, pairing key). Extensions are removed in the browsers.
$ErrorActionPreference = 'SilentlyContinue'
$HostName = 'ir.dgsc.copier_host'
Remove-Item -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName" -Recurse -Force
Remove-Item -Path "HKCU:\Software\Mozilla\NativeMessagingHosts\$HostName" -Recurse -Force
Remove-Item -Path (Join-Path $env:LOCALAPPDATA 'DGSC') -Recurse -Force
Write-Host 'DaryaGold Smart Copier local bridge removed. Close Chrome and Firefox first if a file was in use, then run again.'
