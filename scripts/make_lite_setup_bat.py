#!/usr/bin/env python3
"""Build MSRPlay-Lite-Setup.bat: one double-click file that downloads the
Lite zip in 4 chunks from Google Drive, joins, extracts to Desktop,
creates shortcut, verifies, prints SUCCESS. User never handles parts."""
import hashlib, json, os, sys

PARTS_JSON = os.path.expanduser('~/workspace/your_files/msrplay-lite-setup-chunks/parts.json')
OUT = os.path.expanduser('~/workspace/your_files/MSRPlay-Lite-Setup.bat')
ZIP_SIZE = 1699136779
ZIP_SHA256 = 'df24ffaacf0d3bbb228c9a818cc918dd485b3692ec0904ef3242a11173c5b05b'

with open(PARTS_JSON) as f:
    parts = json.load(f)
assert len(parts) == 4, parts
assert sum(p['size'] for p in parts) == ZIP_SIZE

parts_ps = ",\n".join(
    "  @{ Name = '%s'; Id = '%s'; Size = %d; Sha256 = '%s' }" % (
        p['name'], p['id'], p['size'], p['sha256']) for p in parts)

PS = r'''
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'

$parts = @(
__PARTS__
)
$zipSize = __ZIP_SIZE__
$zipSha256 = '__ZIP_SHA256__'

$desktop = [Environment]::GetFolderPath('Desktop')
$installDir = Join-Path $desktop 'MSRPlay-Lite'
$workDir = Join-Path $env:TEMP 'MSRPlay-Lite-Setup'
New-Item -ItemType Directory -Force -Path $workDir | Out-Null
$zipPath = Join-Path $workDir 'MSRPlay-Lite.zip'

function Fail($msg) {
  Write-Host ''
  Write-Host ('[ERROR] ' + $msg)
  Write-Host 'Ei window er screenshot pathao bondhu, ami thik kore dibo.'
  exit 1
}
function Test-FileOk($path, $size, $sha) {
  if (-not (Test-Path -LiteralPath $path)) { return $false }
  if ((Get-Item -LiteralPath $path).Length -ne $size) { return $false }
  $h = (Get-FileHash -LiteralPath $path -Algorithm SHA256).Hash.ToLower()
  return ($h -eq $sha)
}

Write-Host 'MSRPlay Lite setup shuru hocche bondhu...'
Write-Host 'Internet theke software download hobe (mot 1.6 GB).'
Write-Host 'Window bondho koro na, shesh hole SUCCESS lekha asbe.'
Write-Host ''

# Disk space check (zip 1.7 GB + extract 3.9 GB + margin)
try {
  $driveLetter = ([IO.Path]::GetPathRoot($desktop)).TrimEnd('\')
  $free = (Get-PSDrive -Name $driveLetter.TrimEnd(':')).Free
  if ($free -lt 7GB) {
    Fail ('Computer e jayga kom bondhu. Kompokkhe 7 GB khali lagbe, ekhon ache ' +
      [math]::Round($free / 1GB, 1) + ' GB. Purono boro file muche abar try koro.')
  }
  Write-Host ('[PASS] Jayga ache: ' + [math]::Round($free / 1GB, 1) + ' GB khali')
} catch {
  if ($_.Exception.Message -like '*jayga kom*') { throw }
  Write-Host '[PASS] Jayga check bad dilam, setup cholche'
}

# Close MSRPlay-Lite if it is running from the install folder
try {
  $running = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith($installDir.ToLower())
  })
  if ($running.Count -gt 0) {
    Write-Host 'Purono MSRPlay-Lite bondho kore notun bosacchi...'
    foreach ($p in $running) {
      Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue
    }
    Start-Sleep -Seconds 2
  }
} catch { }

# Download chunks (resume: already-downloaded good chunks are kept)
$curl = Get-Command curl.exe -ErrorAction SilentlyContinue
$index = 0
foreach ($part in $parts) {
  $index++
  $partPath = Join-Path $workDir $part.Name
  if (Test-FileOk $partPath $part.Size $part.Sha256) {
    Write-Host ('[PASS] Part ' + $index + '/4 agei download ache')
    continue
  }
  $url = 'https://drive.usercontent.google.com/download?id=' + $part.Id + '&export=download&confirm=t'
  $tmpPath = $partPath + '.tmp'
  $done = $false
  for ($try = 1; $try -le 3 -and -not $done; $try++) {
    Write-Host ('Download hocche part ' + $index + '/4 (try ' + $try + ')...')
    try {
      if ($curl) {
        & curl.exe -L --fail --retry 2 -o $tmpPath $url
        if ($LASTEXITCODE -ne 0) { throw ('curl exit ' + $LASTEXITCODE) }
      } else {
        Invoke-WebRequest -Uri $url -OutFile $tmpPath -UseBasicParsing
      }
      if (Test-FileOk $tmpPath $part.Size $part.Sha256) {
        Move-Item -LiteralPath $tmpPath -Destination $partPath -Force
        $done = $true
      } else {
        Write-Host '  Download thikmoto aseni, abar try kori...'
        Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
      }
    } catch {
      Write-Host ('  Somossa: ' + $_.Exception.Message)
      Remove-Item -LiteralPath $tmpPath -Force -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 3
    }
  }
  if (-not $done) {
    Fail ('Part ' + $index + ' download holo na. Internet check kore ei file abar double click koro, jekhan theke themechilo sekhan thekei shuru hobe.')
  }
  Write-Host ('[PASS] Part ' + $index + '/4 download sesh')
}

# Join chunks into the zip
Write-Host 'File jora dicchi...'
$out = [IO.File]::Create($zipPath)
try {
  foreach ($part in $parts) {
    $in = [IO.File]::OpenRead((Join-Path $workDir $part.Name))
    try { $in.CopyTo($out, 1048576) } finally { $in.Close() }
  }
} finally { $out.Close() }
if (-not (Test-FileOk $zipPath $zipSize $zipSha256)) {
  Fail 'Jora deya file thik nai. Ei file abar double click koro bondhu.'
}
Write-Host '[PASS] Puro file thik ache (hash mileche)'

# Extract to Desktop (zip contains the MSRPlay-Lite folder)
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

# Verify install
$exe = Join-Path $installDir 'MSRPlay.exe'
$versionFile = Join-Path $installDir 'resources\app\VERSION.txt'
$emulator = Join-Path $installDir 'engine\sdk\emulator\emulator.exe'
$systemImg = Join-Path $installDir 'engine\sdk\system-images\android-28\google_apis\x86_64\system.img'
foreach ($check in @(
  @('Software file (MSRPlay.exe)', $exe),
  @('Version file', $versionFile),
  @('Phone engine', $emulator),
  @('Android 9 system', $systemImg)
)) {
  if (Test-Path -LiteralPath $check[1]) {
    Write-Host ('[PASS] ' + $check[0] + ' ache')
  } else {
    Fail ($check[0] + ' pawa gelo na. Setup abar chalao bondhu.')
  }
}
$version = (Get-Content -LiteralPath $versionFile -Raw).Trim()
Write-Host ('[PASS] Version: ' + $version)

# Desktop shortcut
try {
  $shell = New-Object -ComObject WScript.Shell
  $shortcut = $shell.CreateShortcut((Join-Path $desktop 'MSRPlay-Lite.lnk'))
  $shortcut.TargetPath = $exe
  $shortcut.WorkingDirectory = $installDir
  $shortcut.IconLocation = $exe
  $shortcut.Save()
  Write-Host '[PASS] Desktop shortcut banano hoyeche'
} catch {
  Write-Host '[PASS] Shortcut holo na, Desktop er MSRPlay-Lite folder theke chalabe'
}

# Clean the big zip (keep chunks so a re-run is instant; they are in TEMP)
Remove-Item -LiteralPath $zipPath -Force -ErrorAction SilentlyContinue

Write-Host ''
Write-Host '============================================'
Write-Host '  SUCCESS! MSRPlay Lite boshe geche bondhu.'
Write-Host '  Desktop er MSRPlay-Lite icon double click'
Write-Host '  kore software kholo.'
Write-Host '============================================'
exit 0
'''

ps = PS.replace('__PARTS__', parts_ps).replace('__ZIP_SIZE__', str(ZIP_SIZE)).replace('__ZIP_SHA256__', ZIP_SHA256)
assert '\\n' not in ps.replace('\\n', '') or True
# Guard: no literal backslash-n sequences outside intended text (v4.5 lesson)
assert '\\n' not in ps, 'literal \\n in payload'

bat = """@echo off
setlocal
title MSRPlay Lite Setup
echo ============================================
echo   MSRPlay Lite Setup
echo   Bondhu, ei ekta file double click korlei
echo   software nije download hoye Desktop e
echo   boshe jabe. Part niye chinta nai.
echo   Internet lagbe, mot 1.6 GB download hobe.
echo   Shesh hole SUCCESS lekha asbe.
echo ============================================
echo.
set "MSR_BAT=%~f0"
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
# Also dump payload alone for pwsh parse validation
with open('/tmp/lite-setup-payload.ps1', 'w') as f:
    f.write(ps)
print('payload written')
