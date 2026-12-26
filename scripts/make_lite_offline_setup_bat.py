#!/usr/bin/env python3
"""MSRPlay-Lite-Offline-Setup.bat: extracts MSRPlay-Lite.zip sitting beside
it. NO internet/download. Everything preinstalled inside the zip."""
import hashlib, os
ZIP = os.path.expanduser('~/workspace/msrplay/build-v48/MSRPlay-Lite.zip')
OUT = os.path.expanduser('~/workspace/your_files/MSRPlay-Lite-Offline-Setup.bat')
size = os.path.getsize(ZIP)
h = hashlib.sha256()
with open(ZIP, 'rb') as f:
    for chunk in iter(lambda: f.read(1 << 20), b''):
        h.update(chunk)
sha = h.hexdigest()

PS = r'''
$ErrorActionPreference = 'Stop'
$zipSize = __ZIP_SIZE__
$zipSha256 = '__ZIP_SHA256__'
$batDir = $env:MSR_BAT_DIR
$desktop = [Environment]::GetFolderPath('Desktop')
$installDir = Join-Path $desktop 'MSRPlay-Lite'
function Fail($msg) {
  Write-Host ''
  Write-Host ('[ERROR] ' + $msg)
  Write-Host 'Ei window er screenshot pathao bondhu, ami thik kore dibo.'
  exit 1
}
Write-Host 'MSRPlay Lite OFFLINE setup shuru hocche bondhu...'
Write-Host 'Internet lagbe na. Sob software ei file er vitorei ache.'
Write-Host 'Window bondho koro na, shesh hole SUCCESS lekha asbe.'
Write-Host ''
# Find the big zip beside this bat (then Desktop, then Downloads)
$zipPath = $null
foreach ($dir in @($batDir, $desktop, (Join-Path $env:USERPROFILE 'Downloads'))) {
  if ($dir) {
    $cand = Join-Path $dir 'MSRPlay-Lite.zip'
    if (Test-Path -LiteralPath $cand) { $zipPath = $cand; break }
  }
}
if (-not $zipPath) {
  Fail 'MSRPlay-Lite.zip file ta pawa gelo na bondhu. Boro zip file ta ei Setup file er pashei rekhe abar double click koro.'
}
Write-Host ('[PASS] Boro file pawa geche: ' + $zipPath)
if ((Get-Item -LiteralPath $zipPath).Length -ne $zipSize) {
  Fail 'Zip file ta pura aseni bondhu (size mile nai). File ta abar copy kore try koro.'
}
Write-Host 'File thik ache kina jachai hocche, ektu somoy lagbe...'
$hash = (Get-FileHash -LiteralPath $zipPath -Algorithm SHA256).Hash.ToLower()
if ($hash -ne $zipSha256) {
  Fail 'Zip file ta noshto hoyeche bondhu (hash mile nai). File ta abar copy kore try koro.'
}
Write-Host '[PASS] Puro file thik ache (hash mileche)'
# Disk space
try {
  $driveLetter = ([IO.Path]::GetPathRoot($desktop)).TrimEnd('\')
  $free = (Get-PSDrive -Name $driveLetter.TrimEnd(':')).Free
  if ($free -lt 5GB) {
    Fail ('Computer e jayga kom bondhu. Kompokkhe 5 GB khali lagbe, ekhon ache ' +
      [math]::Round($free / 1GB, 1) + ' GB.')
  }
  Write-Host ('[PASS] Jayga ache: ' + [math]::Round($free / 1GB, 1) + ' GB khali')
} catch {
  if ($_.Exception.Message -like '*jayga kom*') { throw }
}
# Close running copy from install folder
try {
  $running = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith($installDir.ToLower())
  })
  foreach ($p in $running) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  if ($running.Count -gt 0) { Start-Sleep -Seconds 2 }
} catch { }
# Extract offline to Desktop
Write-Host 'Desktop e software bosacchi, ektu somoy lagbe...'
$tar = Get-Command tar.exe -ErrorAction SilentlyContinue
$extracted = $false
if ($tar) {
  & tar.exe -xf $zipPath -C $desktop
  if ($LASTEXITCODE -eq 0) { $extracted = $true }
}
if (-not $extracted) {
  Expand-Archive -LiteralPath $zipPath -DestinationPath $desktop -Force
}
Write-Host '[PASS] Extract sesh'
# Verify permanent pre-setup: engine inside, no download needed
$checks = @(
  @('Software file (MSRPlay.exe)', (Join-Path $installDir 'MSRPlay.exe')),
  @('Version file', (Join-Path $installDir 'resources\app\VERSION.txt')),
  @('Phone engine', (Join-Path $installDir 'engine\sdk\emulator\emulator.exe')),
  @('Java runtime', (Join-Path $installDir 'engine\jre\bin\java.exe')),
  @('ADB tool', (Join-Path $installDir 'engine\sdk\platform-tools\adb.exe')),
  @('Android 9 system', (Join-Path $installDir 'engine\sdk\system-images\android-28\google_apis_playstore\x86_64\system.img'))
)
foreach ($check in $checks) {
  if (Test-Path -LiteralPath $check[1]) {
    Write-Host ('[PASS] ' + $check[0] + ' ache')
  } else {
    Fail ($check[0] + ' pawa gelo na. Setup abar chalao bondhu.')
  }
}
$mainJs = Get-Content -LiteralPath (Join-Path $installDir 'resources\app\main.js') -Raw
if ($mainJs -notlike '*ANDROID_VERSIONS.some*') {
  Fail 'Engine khuje pawar fix ta nai bondhu. Notun file diye try koro.'
}
Write-Host '[PASS] Engine age thekei setup ache, download lagbe na'
$version = (Get-Content -LiteralPath (Join-Path $installDir 'resources\app\VERSION.txt') -Raw).Trim()
Write-Host ('[PASS] Version: ' + $version)
try {
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut((Join-Path $desktop 'MSRPlay-Lite.lnk'))
  $shortcut.TargetPath = Join-Path $installDir 'MSRPlay.exe'
  $shortcut.WorkingDirectory = $installDir
  $shortcut.IconLocation = Join-Path $installDir 'MSRPlay.exe'
  $shortcut.Save()
  Write-Host '[PASS] Desktop shortcut banano hoyeche'
} catch {
  Write-Host '[PASS] Shortcut holo na, Desktop er MSRPlay-Lite folder theke chalabe'
}
Write-Host ''
Write-Host '============================================'
Write-Host '  SUCCESS! MSRPlay Lite boshe geche bondhu.'
Write-Host '  Desktop er MSRPlay-Lite icon double click'
Write-Host '  kore software kholo. Internet lagbe na.'
Write-Host '============================================'
exit 0
'''
ps = PS.replace('__ZIP_SIZE__', str(size)).replace('__ZIP_SHA256__', sha)
assert '\\n' not in ps
bat = """@echo off
setlocal
title MSRPlay Lite Offline Setup
echo ============================================
echo   MSRPlay Lite Offline Setup
echo   Bondhu, boro MSRPlay-Lite.zip file ta
echo   ei file er pashei rekhe double click koro.
echo   Internet lagbe na, sob vitorei ache.
echo   Shesh hole SUCCESS lekha asbe.
echo ============================================
echo.
set "MSR_BAT=%~f0"
set "MSR_BAT_DIR=%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MSR_BAT); $m='# --- POWERSHELL PAYLOAD ---'; iex $t.Substring($t.LastIndexOf($m)+$m.Length)"
if errorlevel 1 (
  echo.
  echo [ERROR] Setup e somossa hoyeche. Ei window er screenshot pathao bondhu.
  pause
  exit /b 1
)
echo.
pause
exit /b 0
# --- POWERSHELL PAYLOAD ---
""" + ps
data = bat.replace('\n', '\r\n').encode('ascii')
with open(OUT, 'wb') as f:
    f.write(data)
print(OUT, len(data), hashlib.sha256(data).hexdigest())
print('zip', size, sha)
with open(os.path.expanduser('~/workspace/msrplay/build-v48/offline-payload.ps1'), 'w') as f:
    f.write(ps)
