#!/usr/bin/env python3
"""Build cumulative self-installing MSRPlay update .bat (v4.7 cumulative fix).

The installer closes MSRPlay + its phone emulators itself (only
processes whose path/command line contains MSRPlay — LDPlayer and
other emulators are never touched), installs to every MSRPlay copy
found, verifies each, and prints SUCCESS only if all pass.
"""
import base64
import hashlib
import os
import sys

ROOT = os.path.join(os.path.dirname(__file__), "..")
APP = os.path.join(ROOT, "app")
DIST = os.path.join(ROOT, "dist-v2", "MSRPlay")
OUT = os.path.expanduser("~/workspace/your_files/MSRPlay-Update-v47.bat")
VERSION = "v4.7"

# (source path, install-relative path)
FILES = [
    (f"{APP}/main.js", "resources/app/main.js"),
    (f"{APP}/preload.js", "resources/app/preload.js"),
    (f"{APP}/VERSION.txt", "resources/app/VERSION.txt"),
    (f"{APP}/package.json", "resources/app/package.json"),
    (f"{APP}/icon.png", "resources/app/icon.png"),
    (f"{APP}/lib/logic.js", "resources/app/lib/logic.js"),
    (f"{APP}/lib/sync.js", "resources/app/lib/sync.js"),
    (f"{APP}/renderer/index.html", "resources/app/renderer/index.html"),
    (f"{APP}/renderer/renderer.js", "resources/app/renderer/renderer.js"),
    (f"{APP}/renderer/style.css", "resources/app/renderer/style.css"),
    (f"{APP}/renderer/strip.html", "resources/app/renderer/strip.html"),
    (f"{APP}/renderer/strip.js", "resources/app/renderer/strip.js"),
]

HEADER = """@echo off
setlocal
title MSRPlay Update v4.7
echo ============================================
echo   MSRPlay v4.7 Update
echo   Bondhu, Phone storage choto kora hoyeche - ekhon 6 phone hobe. Sob fix ekshathe.
echo   MSRPlay khola thakleo somossa nai -
echo   ei file nije bondho kore update bosabe.
echo   Extract korte hobe na.
echo ============================================
echo.
set "MSR_BAT=%~f0"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MSR_BAT); $m='# --- POWERSHELL PAYLOAD ---'; iex $t.Substring($t.LastIndexOf($m)+$m.Length)"
if errorlevel 1 (
  echo.
  echo [ERROR] Update bosate somossa hoyeche. Ei window er screenshot pathao bondhu.
  pause
  exit /b 1
)
echo.
pause
exit /b 0
# --- POWERSHELL PAYLOAD ---
"""

PS_PRE = r"""
$ErrorActionPreference = 'Stop'
$batDir = Split-Path -Parent $env:MSR_BAT

# --- 1. Close MSRPlay + its phones ourselves (no STOP abort) ---
# Match ONLY processes whose exe path or command line contains MSRPlay:
# manager MSRPlay.exe (incl. Electron children / side bars) and phone
# emulators from the MSRPlay engine. LDPlayer / other emulators have
# no MSRPlay in their path and are never touched.
function Test-MsrKill($p) {
  $name = ([string]$p.Name).ToLower()
  $hay = (([string]$p.ExecutablePath) + ' ' + ([string]$p.CommandLine)).ToLower()
  if ($hay -notmatch 'msrplay') { return $false }
  if ($name -eq 'msrplay.exe') { return $true }
  if ($name -eq 'emulator.exe') { return $true }
  if ($name -like 'qemu-system-x86_64*') { return $true }
  return $false
}
function Get-MsrProcs {
  @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { Test-MsrKill $_ })
}
$running = Get-MsrProcs
if ($running.Count -gt 0) {
  Write-Host "MSRPlay bondho kore update bosacchi bondhu..."
  Write-Host ("  (" + $running.Count + " ta MSRPlay process bondho hobe, phone guloo bondho hobe)")
  # Manager first so it cannot restart phones, then the phones.
  $ordered = $running | Sort-Object @{ Expression = { if ($_.Name -eq 'MSRPlay.exe') { 0 } else { 1 } } }, ProcessId
  foreach ($p in $ordered) {
    & taskkill.exe /PID $p.ProcessId /F /T 2>$null | Out-Null
  }
  for ($i = 0; $i -lt 20; $i++) {
    if ((Get-MsrProcs).Count -eq 0) { break }
    Start-Sleep -Milliseconds 500
  }
  $left = Get-MsrProcs
  if ($left.Count -gt 0) {
    Write-Host "Kichu MSRPlay process ekhono bondho hoyni, abar chesta korchi..."
    foreach ($p in $left) { & taskkill.exe /PID $p.ProcessId /F /T 2>$null | Out-Null }
    Start-Sleep -Seconds 2
  }
  if ((Get-MsrProcs).Count -eq 0) {
    Write-Host "MSRPlay bondho hoye geche. Ekhon update bosacchi..."
  } else {
    Write-Host "Sotorko: kichu process bondho hoyni, tobu update bosanor chesta korchi."
  }
} else {
  Write-Host "MSRPlay bondho ache. Update bosacchi bondhu..."
}
Write-Host ""

# --- 2. Find every MSRPlay install ---
$candidates = @(
  (Join-Path $env:USERPROFILE "Downloads\MSRPlay-v4\MSRPlay-v4"),
  (Join-Path $env:USERPROFILE "Downloads\MSRPlay-v4"),
  (Join-Path $env:USERPROFILE "Desktop\MSRPlay-v4\MSRPlay-v4"),
  (Join-Path $env:USERPROFILE "Desktop\MSRPlay-v4"),
  (Join-Path $env:USERPROFILE "Documents\MSRPlay-v4\MSRPlay-v4"),
  (Join-Path $env:USERPROFILE "Documents\MSRPlay-v4"),
  (Join-Path $batDir "MSRPlay-v4\MSRPlay-v4"),
  (Join-Path $batDir "MSRPlay-v4"),
  (Join-Path $env:USERPROFILE "Downloads\MSRPlay-Windows-v2\MSRPlay"),
  (Join-Path $env:USERPROFILE "Downloads\MSRPlay"),
  (Join-Path $env:USERPROFILE "Desktop\MSRPlay-Windows-v2\MSRPlay"),
  (Join-Path $env:USERPROFILE "Desktop\MSRPlay"),
  (Join-Path $env:USERPROFILE "Documents\MSRPlay-Windows-v2\MSRPlay"),
  (Join-Path $env:USERPROFILE "Documents\MSRPlay"),
  (Join-Path $batDir "MSRPlay"),
  (Join-Path $batDir "..\MSRPlay"),
  (Join-Path $batDir "MSRPlay-Windows-v2\MSRPlay"),
  ($batDir)
)
$seen = @{}
$targets = @()
foreach ($c in $candidates) {
  try { $full = [IO.Path]::GetFullPath($c) } catch { continue }
  if ($seen.ContainsKey($full)) { continue }
  $seen[$full] = $true
  $emu = Join-Path $full "engine\sdk\emulator\emulator.exe"
  $res = Join-Path $full "resources\app"
  if ((Test-Path $emu) -and (Test-Path $res)) { $targets += $full }
}
if ($targets.Count -eq 0) {
  Write-Host "[STOP] MSRPlay folder khuje pai ni bondhu."
  Write-Host "Ei file ta Downloads folder e rekhe abar double click koro bondhu."
  exit 1
}
Write-Host ("MSRPlay install paoa geche: " + $targets.Count + " ta")
foreach ($t in $targets) {
  $old = "unknown"
  $vf = Join-Path $t "resources\app\VERSION.txt"
  if (Test-Path $vf) { $old = (Get-Content $vf -Raw).Trim() }
  Write-Host ("  - " + $t + "  [ekhon: " + $old + "]")
}
Write-Host ""
Write-Host "Sob install e update bosano hocche... ektu opekkha koro."
$files = [ordered]@{}
"""

PS_POST = r"""
$allOk = $true
foreach ($t in $targets) {
  foreach ($rel in $files.Keys) {
    $dest = Join-Path $t ($rel -replace '/', '\')
    $dir = Split-Path -Parent $dest
    if (-not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
    [IO.File]::WriteAllBytes($dest, [Convert]::FromBase64String($files[$rel]))
  }
  $vf = Join-Path $t "resources\app\VERSION.txt"
  $idx = Get-Content (Join-Path $t "resources\app\renderer\index.html") -Raw
  $main = Get-Content (Join-Path $t "resources\app\main.js") -Raw
  $logic = Get-Content (Join-Path $t "resources\app\lib\logic.js") -Raw
  $checkDefs = @(
    @('Version v4.7', ((Test-Path $vf) -and ((Get-Content $vf -Raw).Trim() -eq 'MSRPlay v4.7'))),
    @('Screen e v4.7 lekha', ($idx -match 'v4\.7')),
    @('Play Store option nai', ($idx -notmatch 'brandModeChoice')),
    @('Side bar file ache', (Test-Path (Join-Path $t "resources\app\renderer\strip.html"))),
    @('App bondho korle phone bondho', ($main -match 'shutdownAndQuit')),
    @('Phone number fix', ($logic -match 'emulatorPhoneNumber')),
    @('SIM number About fix', ($logic -match 'needsColdBootForNumber')),
    @('Side bar onno tab e lukabe', ($logic -match 'stripVisibility')),
    @('Side bar button kaj', ($main -match 'phoneAction')),
    @('Side bar sada bar dhakbe', ($logic -match 'pickToolbarWindow')),
    @('Side bar gap thakbe na', ($logic -match 'physicalToDipRect')),
    @('Storage choto 4GB default', ($logic -match 'DEFAULT_STORAGE_MB')),
    @('Disk jayga check', ($logic -match 'diskPreflight'))
  )
  $checks = @()
  foreach ($cd in $checkDefs) {
    $checks += [bool]$cd[1]
    if ($cd[1]) { Write-Host ("  [PASS] " + $cd[0]) } else { Write-Host ("  [FAIL] " + $cd[0]) }
  }
  if ($checks -contains $false) {
    $allOk = $false
    Write-Host ("[FAIL] " + $t)
  } else {
    Write-Host ("[OK] " + $t + "  ->  MSRPlay v4.7")
  }
}
Write-Host ""
if (-not $allOk) {
  Write-Host "[ERROR] Kono ekta install e update thikmoto boseni bondhu."
  Write-Host "Ei window er screenshot pathao."
  exit 1
}

# --- Desktop + Start Menu shortcut (William: install, not folder-run) ---
try {
  $exe = Join-Path $targets[0] "MSRPlay.exe"
  $icon = Join-Path $targets[0] "resources\app\icon.ico"
  if (-not (Test-Path $icon)) { $icon = $exe }
  $ws = New-Object -ComObject WScript.Shell
  $desktop = [Environment]::GetFolderPath('Desktop')
  $startMenu = Join-Path ([Environment]::GetFolderPath('Programs')) "MSRPlay"
  foreach ($lnkPath in @((Join-Path $desktop "MSRPlay.lnk"), (Join-Path $startMenu "MSRPlay.lnk"))) {
    $lnkDir = Split-Path -Parent $lnkPath
    if (-not (Test-Path $lnkDir)) { New-Item -ItemType Directory -Force -Path $lnkDir | Out-Null }
    $sc = $ws.CreateShortcut($lnkPath)
    $sc.TargetPath = $exe
    $sc.WorkingDirectory = $targets[0]
    $sc.IconLocation = $icon
    $sc.Description = "MSRPlay"
    $sc.Save()
  }
  Write-Host "[PASS] Desktop + Start Menu shortcut banano hoyeche"
} catch {
  Write-Host ("[FAIL] Shortcut banano jayni: " + $_.Exception.Message)
}

Write-Host "============================================"
Write-Host "SUCCESS! Fix bosano hoye geche bondhu."
Write-Host "Ekhon Desktop er MSRPlay icon double click korlei software khulbe bondhu."
Write-Host "Folder e giye chalate hobe na. Upore v4.7 dekhbe."
Write-Host "Phone Start dile pashe EKTA kalo bar thakbe, sada bar dekhabe na bondhu."
Write-Host "Baki phone gulo ekhon Start hobe bondhu - storage 4GB kora hoyeche."
Write-Host "App bondho korle sob phone o bondho hobe."
Write-Host "============================================"
exit 0
"""


def main():
    # Guard against stale verify strings (the v4.2 FAIL cause: installer
    # checked index.html for 'v4.1' after label moved to v4.2).
    idx = open(f"{APP}/renderer/index.html").read()
    assert "v4.7" in idx, "index.html label is not v4.7"
    assert open(f"{APP}/VERSION.txt").read().strip() == "MSRPlay v4.7"
    assert "brandModeChoice" not in idx
    assert "shutdownAndQuit" in open(f"{APP}/main.js").read()
    assert "phoneAction" in open(f"{APP}/main.js").read()
    logic = open(f"{APP}/lib/logic.js").read()
    assert "emulatorPhoneNumber" in logic and "stripVisibility" in logic and "needsColdBootForNumber" in logic
    assert "pickToolbarWindow" in logic and "physicalToDipRect" in logic
    assert "diskPreflight" in logic and "DEFAULT_STORAGE_MB" in logic
    parts = [HEADER, PS_PRE]
    for src, rel in FILES:
        data = open(src, "rb").read()
        b64 = base64.b64encode(data).decode()
        wrapped = "\n".join(b64[i:i + 100] for i in range(0, len(b64), 100))
        parts.append(f"\n$files['{rel}'] = @'\n{wrapped}\n'@\n")
    parts.append(PS_POST)
    text = "".join(parts)
    # Guard: literal \n in raw PS strings caused v4.5 ParserError on
    # William's PC (line 4020). Base64/header contain no backslash-n,
    # so any occurrence is a generator escaping bug — refuse to build.
    assert "\\n" not in PS_PRE + PS_POST, "literal backslash-n in PS payload"
    assert all(ord(c) < 128 for c in text), "installer must be ASCII-only"
    blob = text.replace("\r\n", "\n").replace("\n", "\r\n").encode("ascii")
    with open(OUT, "wb") as f:
        f.write(blob)
    print(f"{OUT}  {len(blob)} bytes  sha256={hashlib.sha256(blob).hexdigest()}")
    print(f"embedded files: {len(FILES)}")


if __name__ == "__main__":
    sys.exit(main())
