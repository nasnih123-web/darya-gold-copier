# DaryaGold Smart Copier - local bridge installer (current Windows user only, no administrator rights).
# 1) copies dgsc-host.exe to %LOCALAPPDATA%\DGSC
# 2) creates the pairing key (32 random bytes) once - never overwritten - readable by this user only
# 3) writes the two Native Messaging host manifests and registers them under HKCU for Chrome and Firefox
$ErrorActionPreference = 'Stop'
$HostName = 'ir.dgsc.copier_host'
$ChromeId = 'biimiiinclpppkfchbngoddhflnbndib'   # fixed by the "key" in the Chrome extension manifest
$GeckoId  = 'darya-gold-copier@local'
$Src  = Split-Path -Parent $MyInvocation.MyCommand.Path
$Dest = Join-Path $env:LOCALAPPDATA 'DGSC'
$Exe  = Join-Path $Dest 'dgsc-host.exe'
$Key  = Join-Path $Dest 'pairing.key'

Write-Host '== DaryaGold Smart Copier: installing the local bridge =='
New-Item -ItemType Directory -Force -Path $Dest | Out-Null

# A running dgsc-host.exe (started by an open Chrome/Firefox) locks the file: "Copy-Item: file in use".
# Stop only OUR installed copy (same path), after saying so; the browsers start it again when they reopen.
function Get-InstalledHost {
  Get-Process -Name 'dgsc-host' -ErrorAction SilentlyContinue | Where-Object {
    try { $_.Path -and ([IO.Path]::GetFullPath($_.Path) -ieq [IO.Path]::GetFullPath($Exe)) } catch { $false }
  }
}
$running = @(Get-InstalledHost)
if ($running.Count -gt 0) {
  Write-Host ("WARNING: {0} running copy/copies of {1} (started by Chrome/Firefox). They will be stopped now;" -f $running.Count, $Exe) -ForegroundColor Yellow
  Write-Host '         copying stops in both browsers until you close and reopen them (open trades are not touched).' -ForegroundColor Yellow
  $running | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
  $running | ForEach-Object { try { $_.WaitForExit(5000) | Out-Null } catch { } }
}
$copied = $false
for ($i = 1; $i -le 5 -and -not $copied; $i++) {
  try {
    Copy-Item -Force (Join-Path $Src 'dgsc-host.exe') $Exe -ErrorAction Stop
    $copied = $true
  } catch {
    if ($i -eq 5) {
      Write-Host ''
      Write-Host "ERROR: could not replace $Exe - it is still in use." -ForegroundColor Red
      Write-Host '       Close Chrome and Firefox completely (also from the system tray), then run install.cmd again.' -ForegroundColor Red
      Write-Host "       Details: $($_.Exception.Message)" -ForegroundColor Red
      exit 1
    }
    Get-InstalledHost | ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
    Start-Sleep -Milliseconds (500 * $i)
  }
}
$DiagSrc = Join-Path $Src 'diag.cmd'
if (Test-Path $DiagSrc) { Copy-Item -Force $DiagSrc (Join-Path $Dest 'diag.cmd') }
# Files extracted from a downloaded zip carry "Mark of the Web"; the browser starts the host silently, so clear it
# on our own copied exe (same as Properties > Unblock). This does not change any Windows security setting.
Unblock-File -Path $Exe

$r = & $Exe --gen-key $Key
if ($LASTEXITCODE -ne 0) { throw 'could not create the pairing key' }
# Key file: only the current user (no inheritance).
& icacls $Key /inheritance:r /grant:r "$($env:USERNAME):(R,W)" | Out-Null

$utf8 = New-Object System.Text.UTF8Encoding $false   # no BOM (Chrome rejects a BOM in the manifest)
$chrome  = [ordered]@{ name = $HostName; description = 'DaryaGold Smart Copier local bridge'; path = $Exe; type = 'stdio'; allowed_origins = @("chrome-extension://$ChromeId/") }
$firefox = [ordered]@{ name = $HostName; description = 'DaryaGold Smart Copier local bridge'; path = $Exe; type = 'stdio'; allowed_extensions = @($GeckoId) }
$ChromeManifest  = Join-Path $Dest "$HostName.chrome.json"
$FirefoxManifest = Join-Path $Dest "$HostName.firefox.json"
[IO.File]::WriteAllText($ChromeManifest,  ($chrome  | ConvertTo-Json), $utf8)
[IO.File]::WriteAllText($FirefoxManifest, ($firefox | ConvertTo-Json), $utf8)

New-Item -Path "HKCU:\Software\Google\Chrome\NativeMessagingHosts\$HostName" -Value $ChromeManifest -Force | Out-Null
New-Item -Path "HKCU:\Software\Mozilla\NativeMessagingHosts\$HostName" -Value $FirefoxManifest -Force | Out-Null

$fp = & $Exe --fingerprint $Key
Write-Host ''
Write-Host "Installed to: $Dest"
Write-Host "Pairing key: $r (fingerprint $fp - both extensions must show this same code)"
Write-Host 'Now close Chrome and Firefox completely and open them again.'
Write-Host "If the two browsers do not connect: run diag.cmd (also in $Dest) and send diag.txt from your Desktop."
