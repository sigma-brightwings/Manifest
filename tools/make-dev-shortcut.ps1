# make-dev-shortcut.ps1 - a "Manifest (dev)" shortcut on the desktop (2026-12-19).
#
#     powershell -ExecutionPolicy Bypass -File tools\make-dev-shortcut.ps1
#
# The built app (dist\win-unpacked\Manifest.exe) opens the game directly,
# as a player's does. Started with --dev it is a developer's run: the
# launcher, the developer panel and the station designers' plans bridge.
$root = Split-Path -Parent $PSScriptRoot
$exe = Join-Path $root 'dist\win-unpacked\Manifest.exe'
if (-not (Test-Path $exe)) { Write-Error "No built app at $exe - build it first (npx electron-builder --win --dir)"; exit 1 }
$lnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Manifest (dev).lnk'
$sh = New-Object -ComObject WScript.Shell
$s = $sh.CreateShortcut($lnk)
$s.TargetPath = $exe
$s.Arguments = '--dev'
$s.WorkingDirectory = Split-Path -Parent $exe
$s.IconLocation = $exe
$s.Description = 'Manifest - developer launcher'
$s.Save()
Write-Output "Made $lnk"
