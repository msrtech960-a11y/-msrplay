#!/usr/bin/env python3
"""Build cumulative self-installing MSRPlay update .bat (v3.5).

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
OUT = os.path.expanduser("~/workspace/your_files/MSRPlay-Update-All-v35.bat")
VERSION = "v3.5"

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
    (f"{DIST}/engine/sdk/emulator/package.xml", "engine/sdk/emulator/package.xml"),
    (f"{DIST}/engine/sdk/platform-tools/package.xml", "engine/sdk/platform-tools/package.xml"),
    (f"{DIST}/engine/sdk/cmdline-tools/latest/package.xml", "engine/sdk/cmdline-tools/latest/package.xml"),
    (f"{DIST}/engine/sdk/platforms/android-36/package.xml", "engine/sdk/platforms/android-36/package.xml"),
    (f"{DIST}/engine/sdk/system-images/android-36/google_apis_playstore/x86_64/package.xml",
     "engine/sdk/system-images/android-36/google_apis_playstore/x86_64/package.xml"),
    (f"{ROOT}/README-Bangla.txt", "README-Bangla.txt"),
]

HEADER = """@echo off
setlocal
title MSRPlay Update v3.5 - All in One
echo ============================================
echo   MSRPlay v3.5 Update - All in One
echo   Bondhu, sob update ekshathe bosbe.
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
  $checks = @()
  $vf = Join-Path $t "resources\app\VERSION.txt"
  $checks += ((Test-Path $vf) -and ((Get-Content $vf -Raw).Trim() -eq 'MSRPlay v3.5'))
  $idx = Get-Content (Join-Path $t "resources\app\renderer\index.html") -Raw
  $checks += ($idx -match 'v3\.5')
  $checks += ($idx -notmatch 'brandModeChoice')
  $checks += (Test-Path (Join-Path $t "resources\app\renderer\strip.html"))
  $main = Get-Content (Join-Path $t "resources\app\main.js") -Raw
  $checks += ($main -match 'shutdownAndQuit')
  $logic = Get-Content (Join-Path $t "resources\app\lib\logic.js") -Raw
  $checks += ($logic -match 'installerKillMatch')
  if ($checks -contains $false) {
    $allOk = $false
    Write-Host ("[FAIL] " + $t)
  } else {
    Write-Host ("[OK] " + $t + "  ->  MSRPlay v3.5")
  }
}
Write-Host ""
if (-not $allOk) {
  Write-Host "[ERROR] Kono ekta install e update thikmoto boseni bondhu."
  Write-Host "Ei window er screenshot pathao."
  exit 1
}
Write-Host "============================================"
Write-Host "SUCCESS! Fix bosano hoye geche bondhu."
Write-Host "Ekhon MSRPlay chalao - upore v3.5 dekhbe."
Write-Host "Phone Start korle pashe Control side bar asbe."
Write-Host "App bondho korle sob phone o bondho hobe."
Write-Host "============================================"
exit 0
"""


def main():
    parts = [HEADER, PS_PRE]
    for src, rel in FILES:
        data = open(src, "rb").read()
        b64 = base64.b64encode(data).decode()
        wrapped = "\n".join(b64[i:i + 100] for i in range(0, len(b64), 100))
        parts.append(f"\n$files['{rel}'] = @'\n{wrapped}\n'@\n")
    parts.append(PS_POST)
    text = "".join(parts)
    assert all(ord(c) < 128 for c in text), "installer must be ASCII-only"
    blob = text.replace("\r\n", "\n").replace("\n", "\r\n").encode("ascii")
    with open(OUT, "wb") as f:
        f.write(blob)
    print(f"{OUT}  {len(blob)} bytes  sha256={hashlib.sha256(blob).hexdigest()}")
    print(f"embedded files: {len(FILES)}")


if __name__ == "__main__":
    sys.exit(main())
