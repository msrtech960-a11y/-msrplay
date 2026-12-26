import base64, hashlib, pathlib
root = pathlib.Path.home() / "workspace/msrplay"
main = (root / "dist-lite/MSRPlay-Lite/resources/app/main.js").read_bytes()
b64 = base64.b64encode(main).decode()
chunks = "\n".join("  '" + b64[i:i+100] + "'" for i in range(0, len(b64), 100))
ps = r'''
$ErrorActionPreference = 'Stop'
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
$b64 = @(
__CHUNKS__
) -join ''
$bytes = [Convert]::FromBase64String($b64)
$allOk = $true
foreach ($dir in $installs) {
  $target = Join-Path $dir 'resources\app\main.js'
  [IO.File]::WriteAllBytes($target, $bytes)
  $text = [IO.File]::ReadAllText($target)
  $checks = @(
    @{ Name = 'Engine fix boseche'; Ok = $text.Contains("imageDir(api, 'brand')") },
    @{ Name = 'Android 9 engine ache'; Ok = (Test-Path -LiteralPath (Join-Path $dir 'engine\sdk\system-images\android-28\google_apis\x86_64\system.img')) },
    @{ Name = 'Phone engine ache'; Ok = (Test-Path -LiteralPath (Join-Path $dir 'engine\sdk\emulator\emulator.exe')) },
    @{ Name = 'Software file ache'; Ok = (Test-Path -LiteralPath (Join-Path $dir 'MSRPlay.exe')) }
  )
  Write-Host ('Install: ' + $dir)
  foreach ($c in $checks) {
    if ($c.Ok) { Write-Host ('[PASS] ' + $c.Name) } else { Write-Host ('[FAIL] ' + $c.Name); $allOk = $false }
  }
  try {
    $shell = New-Object -ComObject WScript.Shell
    $lnk = $shell.CreateShortcut((Join-Path $desktop 'MSRPlay-Lite.lnk'))
    $lnk.TargetPath = Join-Path $dir 'MSRPlay.exe'
    $lnk.WorkingDirectory = $dir
    $lnk.Save()
    Write-Host '[PASS] Desktop shortcut thik kora hoyeche'
  } catch { Write-Host '[FAIL] Desktop shortcut'; $allOk = $false }
}
if (-not $allOk) { Write-Host '[ERROR] Kono ekta check fail koreche bondhu, screenshot pathao.'; exit 1 }
Write-Host ''
Write-Host 'SUCCESS! Engine fix boshe geche bondhu.'
Write-Host 'Desktop er MSRPlay-Lite icon double click kore software kholo.'
Write-Host 'Ekhon Engine paoa jabe, download lagbe na. Notun Phone baniye Start dao.'
'''
ps = ps.replace("__CHUNKS__", chunks)
bat = "@echo off\r\nsetlocal\r\ntitle MSRPlay Lite Engine Fix\r\n"
bat += "echo MSRPlay Lite Engine Fix bosche bondhu...\r\n"
bat += 'set "MSR_BAT=%~f0"\r\n'
bat += 'powershell -NoProfile -ExecutionPolicy Bypass -Command "$t=[IO.File]::ReadAllText($env:MSR_BAT); $m=\'# --- POWERSHELL PAYLOAD ---\'; iex $t.Substring($t.LastIndexOf($m)+$m.Length)"\r\n'
bat += "if errorlevel 1 ( echo. & echo [ERROR] Fix boseni bondhu, screenshot pathao. & pause & exit /b 1 )\r\n"
bat += "echo.\r\npause\r\nexit /b 0\r\n# --- POWERSHELL PAYLOAD ---\r\n"
bat += ps.replace("\n", "\r\n")
assert "\\n" not in ps, "literal backslash-n in payload"
out = pathlib.Path.home() / "workspace/your_files/MSRPlay-Lite-Engine-Fix.bat"
out.write_bytes(bat.encode("ascii"))
print(out, out.stat().st_size, hashlib.sha256(out.read_bytes()).hexdigest())
# verify embedded roundtrip
import re
found = "".join(re.findall(r"'([A-Za-z0-9+/=]{50,})'", ps))
assert base64.b64decode(found) == main
print("embedded main.js MATCH", len(main))
