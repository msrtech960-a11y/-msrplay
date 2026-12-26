#!/usr/bin/env python3
"""Cumulative update for installed MSRPlay Lite: one white bar, sync fix,
Play Store image (downloaded from Google if missing), logo wallpaper helper."""
import base64, hashlib, pathlib
root = pathlib.Path.home() / "workspace/msrplay"
app = root / "dist-lite/MSRPlay-Lite/resources/app"
files = {
    "resources\\app\\main.js": app / "main.js",
    "resources\\app\\lib\\logic.js": app / "lib/logic.js",
    "resources\\app\\lib\\sync.js": app / "lib/sync.js",
    "resources\\app\\renderer\\renderer.js": app / "renderer/renderer.js",
    "resources\\app\\renderer\\index.html": app / "renderer/index.html",
    "resources\\app\\VERSION.txt": app / "VERSION.txt",
    "resources\\app\\msr-wallpaper-helper.dex": app / "msr-wallpaper-helper.dex",
}
entries = []
for rel, path in files.items():
    data = path.read_bytes()
    entries.append((rel, base64.b64encode(data).decode(), hashlib.sha256(data).hexdigest()))
ps_files = ",\n".join(
    "  @{ Rel = '%s'; Sha = '%s'; B64 = '%s' }" % (rel, sha, b64)
    for rel, b64, sha in entries)
PS = r'''
$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$ProgressPreference = 'SilentlyContinue'
$desktop = [Environment]::GetFolderPath('Desktop')
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$candidates = @(
  (Join-Path $desktop 'MSRPlay-Lite'),
  (Join-Path $desktop 'MSRPlay-Lite\MSRPlay-Lite'),
  (Join-Path $downloads 'MSRPlay-Lite'),
  (Join-Path $downloads 'MSRPlay-Lite\MSRPlay-Lite')
)
$installs = @($candidates | Where-Object {
  (Test-Path -LiteralPath (Join-Path $_ 'MSRPlay.exe')) -and
  (Test-Path -LiteralPath (Join-Path $_ 'resources\app\main.js'))
} | Select-Object -Unique)
if ($installs.Count -eq 0) {
  Write-Host '[FAIL] MSRPlay-Lite folder paoa jayni bondhu. Desktop e MSRPlay-Lite ache kina dekho.'
  exit 1
}
foreach ($dir in $installs) {
  $procs = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object {
    $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith($dir.ToLower())
  })
  foreach ($p in $procs) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
}
Start-Sleep -Seconds 2
$files = @(
__FILES__
)
$allOk = $true
foreach ($dir in $installs) {
  Write-Host ('Install: ' + $dir)
  foreach ($f in $files) {
    $target = Join-Path $dir $f.Rel
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    [IO.File]::WriteAllBytes($target, [Convert]::FromBase64String($f.B64))
    $h = (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash.ToLower()
    if ($h -eq $f.Sha) { Write-Host ('[PASS] ' + $f.Rel) }
    else { Write-Host ('[FAIL] ' + $f.Rel); $allOk = $false }
  }
  # Play Store Android 9 image: download from Google if missing (989 MB)
  $imgDir = Join-Path $dir 'engine\sdk\system-images\android-28\google_apis_playstore'
  $systemImg = Join-Path $imgDir 'x86_64\system.img'
  if (Test-Path -LiteralPath $systemImg) {
    Write-Host '[PASS] Play Store Android 9 agei ache'
  } else {
    Write-Host 'Play Store Android 9 download hocche (989 MB, internet lagbe)...'
    $zip = Join-Path $env:TEMP 'sysimg28-playstore.zip'
    $url = 'https://dl.google.com/android/repository/sys-img/google_apis_playstore/x86_64-28_r08.zip'
    $curl = Get-Command curl.exe -ErrorAction SilentlyContinue
    if ($curl) { & curl.exe -L --fail -o $zip $url; if ($LASTEXITCODE -ne 0) { throw 'download fail' } }
    else { Invoke-WebRequest -Uri $url -OutFile $zip -UseBasicParsing }
    New-Item -ItemType Directory -Force -Path $imgDir | Out-Null
    $tar = Get-Command tar.exe -ErrorAction SilentlyContinue
    if ($tar) { & tar.exe -xf $zip -C $imgDir } else { Expand-Archive -LiteralPath $zip -DestinationPath $imgDir -Force }
    if (Test-Path -LiteralPath $systemImg) { Write-Host '[PASS] Play Store Android 9 boshe geche' }
    else { Write-Host '[FAIL] Play Store image boseni'; $allOk = $false }
  }
  $mainText = [IO.File]::ReadAllText((Join-Path $dir 'resources\app\main.js'))
  $checks = @(
    @{ Name = 'Sync fix (adb root + diagnostics)'; Ok = $mainText.Contains('[sync] adb root') },
    @{ Name = 'Wallpaper helper'; Ok = $mainText.Contains('MSR_WALLPAPER_OK') },
    @{ Name = 'Play Store migration'; Ok = $mainText.Contains('[playstore]') },
    @{ Name = 'Version Lite v5.0'; Ok = ([IO.File]::ReadAllText((Join-Path $dir 'resources\app\VERSION.txt'))).Contains('Lite v5.0') }
  )
  foreach ($c in $checks) {
    if ($c.Ok) { Write-Host ('[PASS] ' + $c.Name) } else { Write-Host ('[FAIL] ' + $c.Name); $allOk = $false }
  }
  try {
    $shell = New-Object -ComObject WScript.Shell
    $lnk = $shell.CreateShortcut((Join-Path $desktop 'MSRPlay-Lite.lnk'))
    $lnk.TargetPath = Join-Path $dir 'MSRPlay.exe'
    $lnk.WorkingDirectory = $dir
    $lnk.Save()
    Write-Host '[PASS] Desktop shortcut'
  } catch { Write-Host '[FAIL] Desktop shortcut'; $allOk = $false }
}
if (-not $allOk) { Write-Host '[ERROR] Kono ekta check fail koreche bondhu, screenshot pathao.'; exit 1 }
Write-Host ''
Write-Host 'SUCCESS! MSRPlay Lite v5.0 update boshe geche bondhu.'
Write-Host 'Desktop er MSRPlay-Lite icon diye software kholo, phone Start dao.'
Write-Host 'Ekta sada bar, Control button, Play Store, logo wallpaper thakbe.'
Write-Host 'Sync: master phone e Control, follower tick, Start Control.'
'''
ps = PS.replace("__FILES__", ps_files)
assert "\\n" not in ps
bat = "@echo off\r\nsetlocal\r\ntitle MSRPlay Lite Update v5.0\r\n"
bat += "echo MSRPlay Lite v5.0 update bosche bondhu...\r\n"
bat += "echo Ekta sada bar + Sync + Play Store + logo wallpaper.\r\n"
bat += 'set "MSR_BAT=%~f0"\r\n'
bat += 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MSR_BAT); $m=\'# --- POWERSHELL PAYLOAD ---\'; iex $t.Substring($t.LastIndexOf($m)+$m.Length)"\r\n'
bat += "if errorlevel 1 ( echo. & echo [ERROR] Update boseni bondhu, screenshot pathao. & pause & exit /b 1 )\r\n"
bat += "echo.\r\npause\r\nexit /b 0\r\n# --- POWERSHELL PAYLOAD ---\r\n"
bat += ps.replace("\n", "\r\n")
out = pathlib.Path.home() / "workspace/your_files/MSRPlay-Lite-Update-v50.bat"
out.write_bytes(bat.encode("ascii"))
print(out, out.stat().st_size, hashlib.sha256(out.read_bytes()).hexdigest())
for rel, b64, sha in entries:
    assert hashlib.sha256(base64.b64decode(b64)).hexdigest() == sha
print("embedded files MATCH", len(entries))
