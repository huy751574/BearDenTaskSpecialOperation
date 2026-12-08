# Checks this machine, builds the agents and says what to do next. Changes nothing outside this folder
# unless you pass -AddToPath (then this folder is added to your user PATH so `den` works anywhere).
param([switch]$AddToPath)
$ErrorActionPreference = 'Stop'
$here = $PSScriptRoot

function Need($name, $hint) {
  $c = Get-Command $name -ErrorAction SilentlyContinue
  if (-not $c) { Write-Host "MISSING  $name - $hint" -ForegroundColor Red; return $false }
  Write-Host "ok       $name ($($c.Source))"
  return $true
}
$ok = (Need node 'install Node.js 20 or newer: https://nodejs.org') -and (Need git 'install Git: https://git-scm.com')
$claude = Need claude 'install Claude Code to let agents run tasks (the rest works without it): https://claude.com/claude-code'
if (-not $ok) { exit 1 }
$major = [int]((node -p "process.versions.node.split('.')[0]"))
if ($major -lt 20) { Write-Host "Node $major is too old: 20 or newer is needed" -ForegroundColor Red; exit 1 }

node "$here\den.mjs" build
if ($LASTEXITCODE -ne 0) { exit 1 }
node "$here\den.mjs" doctor
if ($LASTEXITCODE -ne 0) { exit 1 }

if ($AddToPath) {
  $p = [Environment]::GetEnvironmentVariable('Path', 'User')
  if (($p -split ';') -notcontains $here) { [Environment]::SetEnvironmentVariable('Path', "$p;$here", 'User'); Write-Host "added $here to your user PATH (open a new terminal)" }
}
Write-Host ''
Write-Host 'Ready. Next:'
Write-Host '  .\den init --name "Your Company" --mission "What it is for"'
Write-Host '  .\den ui                      # the cards, in your browser'
Write-Host '  .\den task new --title ".." --assignee builder --goal ".." --done ".."'
if (-not $claude) { Write-Host '  (install Claude Code before `den run`)' }
