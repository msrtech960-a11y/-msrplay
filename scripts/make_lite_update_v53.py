#!/usr/bin/env python3
"""Cumulative v5.3 update: clipboard sync PC<->phone + white bar attach/hide fix."""
import base64, hashlib, pathlib
root = pathlib.Path.home() / "workspace/msrplay"
app = root / "dist-lite/MSRPlay-Lite/resources/app"
files = {
    r"resources\app\main.js": app / "main.js",
    r"resources\app\lib\logic.js": app / "lib/logic.js",
    r"resources\app\lib\sync.js": app / "lib/sync.js",
    r"resources\app\renderer\renderer.js": app / "renderer/renderer.js",
    r"resources\app\renderer\index.html": app / "renderer/index.html",
    r"resources\app\VERSION.txt": app / "VERSION.txt",
    r"resources\app\msr-wallpaper-helper.dex": app / "msr-wallpaper-helper.dex",
    r"resources\app\msr-clipboard-helper.dex": app / "msr-clipboard-helper.dex",
    r"resources\app\msr-helper.apk": app / "msr-helper.apk",
    r"resources\app\preload.js": app / "preload.js",
    r"resources\app\renderer\strip.html": app / "renderer/strip.html",
    r"resources\app\renderer\strip.js": app / "renderer/strip.js",
}
entries = []
for rel, path in files.items():
    data = path.read_bytes()
    entries.append((rel, base64.b64encode(data).decode(), hashlib.sha256(data).hexdigest()))
ps_files = ",\n".join("  @{ Rel = '%s'; Sha = '%s'; B64 = '%s' }" % (r, sha, b) for r, b, sha in entries)
PS = r'''
$ErrorActionPreference = 'Stop'
$desktop = [Environment]::GetFolderPath('Desktop')
$downloads = Join-Path $env:USERPROFILE 'Downloads'
$candidates = @((Join-Path $desktop 'MSRPlay-Lite'),(Join-Path $desktop 'MSRPlay-Lite\MSRPlay-Lite'),(Join-Path $downloads 'MSRPlay-Lite'),(Join-Path $downloads 'MSRPlay-Lite\MSRPlay-Lite'))
$installs = @($candidates | Where-Object { (Test-Path -LiteralPath (Join-Path $_ 'MSRPlay.exe')) -and (Test-Path -LiteralPath (Join-Path $_ 'resources\app\main.js')) } | Select-Object -Unique)
if ($installs.Count -eq 0) { Write-Host '[FAIL] MSRPlay-Lite folder paoa jayni bondhu.'; exit 1 }
foreach ($dir in $installs) {
  $procs = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.ExecutablePath -and $_.ExecutablePath.ToLower().StartsWith($dir.ToLower()) })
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
    if ($h -eq $f.Sha) { Write-Host ('[PASS] ' + $f.Rel) } else { Write-Host ('[FAIL] ' + $f.Rel); $allOk = $false }
  }
  $mainText = [IO.File]::ReadAllText((Join-Path $dir 'resources\app\main.js'))
  $logicText = [IO.File]::ReadAllText((Join-Path $dir 'resources\app\lib\logic.js'))
  $checks = @(
    @{ Name = 'Helper APK wallpaper+clipboard'; Ok = $mainText.Contains('msr-helper.apk') -and $mainText.Contains('pasteToPhone') },
    @{ Name = 'Wallpaper helper APK fix'; Ok = $mainText.Contains('com.msrplay.helper/.HelperActivity') -and $mainText.Contains('msr-logo-v5') },
    @{ Name = 'Sada bar manager er upore lukabe'; Ok = $logicText.Contains('MSRPlay Control') },
    @{ Name = 'Bar attach fast follow'; Ok = $logicText.Contains('Start-Sleep -Milliseconds 60') },
    @{ Name = 'Version Lite v5.3'; Ok = ([IO.File]::ReadAllText((Join-Path $dir 'resources\app\VERSION.txt'))).Contains('Lite v5.3') }
  )
  foreach ($c in $checks) { if ($c.Ok) { Write-Host ('[PASS] ' + $c.Name) } else { Write-Host ('[FAIL] ' + $c.Name); $allOk = $false } }
  try {
    $shell = New-Object -ComObject WScript.Shell
    $lnk = $shell.CreateShortcut((Join-Path $desktop 'MSRPlay-Lite.lnk'))
    $lnk.TargetPath = Join-Path $dir 'MSRPlay.exe'; $lnk.WorkingDirectory = $dir; $lnk.Save()
    Write-Host '[PASS] Desktop shortcut'
  } catch { Write-Host '[FAIL] Desktop shortcut'; $allOk = $false }
}
if (-not $allOk) { Write-Host '[ERROR] Kono ekta check fail koreche bondhu, screenshot pathao.'; exit 1 }
Write-Host ''
Write-Host 'SUCCESS! MSRPlay Lite v5.3 update boshe geche bondhu.'
Write-Host 'Desktop icon diye kholo, phone Start dao.'
Write-Host 'Phone Start dile MSR logo wallpaper bosbe. Copy kore side bar-er Paste button chaplei phone-e bosbe.'
'''
ps = PS.replace("__FILES__", ps_files)
assert "\\n" not in ps
bat = "@echo off\r\nsetlocal\r\ntitle MSRPlay Lite Update v5.3\r\n"
bat += "echo MSRPlay Lite v5.3 update bosche bondhu...\r\n"
bat += "echo Wallpaper logo + Paste button + copy-paste fix.\r\n"
bat += 'set "MSR_BAT=%~f0"\r\n'
bat += 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MSR_BAT); $m=\'# --- POWERSHELL PAYLOAD ---\'; iex $t.Substring($t.LastIndexOf($m)+$m.Length)"\r\n'
bat += "if errorlevel 1 ( echo. & echo [ERROR] Update boseni bondhu, screenshot pathao. & pause & exit /b 1 )\r\n"
bat += "echo.\r\npause\r\nexit /b 0\r\n# --- POWERSHELL PAYLOAD ---\r\n"
bat += ps.replace("\n", "\r\n")
out = pathlib.Path.home() / "workspace/your_files/MSRPlay-Lite-Update-v53.bat"
out.write_bytes(bat.encode("ascii"))
for rel, b64, sha in entries:
    assert hashlib.sha256(base64.b64decode(b64)).hexdigest() == sha
print(out, out.stat().st_size, hashlib.sha256(out.read_bytes()).hexdigest())
print("embedded MATCH", len(entries))
