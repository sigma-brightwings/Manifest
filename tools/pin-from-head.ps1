# pin-from-head.ps1 - take the universe pin from the last COMMIT, not the working tree.
# Use when uncommitted work might already have moved something: the pin then
# records what pushed careers stand on, and the test judges the new work.
#     powershell -File tools\pin-from-head.ps1
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$wt = Join-Path $env:TEMP 'mg-head-pin'
Set-Location $root
if (Test-Path $wt) { git worktree remove --force $wt }
git worktree add --detach $wt HEAD | Out-Null
Copy-Item tools\universe-fingerprint.js, tools\pin-universe.js (Join-Path $wt 'tools')
# HEAD's save.js may predate the VERSION export; add it in the scratch copy only.
node -e "const fs=require('fs');const p=process.argv[1];let c=fs.readFileSync(p,'utf8');if(c.indexOf('VERSION: VERSION')<0)c=c.replace('SLOT_COUNT: SLOT_COUNT,','SLOT_COUNT: SLOT_COUNT, VERSION: VERSION,');fs.writeFileSync(p,c,'utf8')" (Join-Path $wt 'src\save.js')
Push-Location $wt
try { node tools\pin-universe.js } finally { Pop-Location }
Copy-Item (Join-Path $wt 'test\universe-pin.json') test\universe-pin.json -Force
git worktree remove --force $wt
git worktree prune
