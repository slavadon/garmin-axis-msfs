param(
  [string]$ProcessPattern = 'axis_simulator|PilotLauncher'
)

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$win32 = Join-Path $scriptDir 'win32_trainer.ps1'
$outDir = Join-Path (Split-Path -Parent $scriptDir) 'captures\trainer'
New-Item -ItemType Directory -Force -Path $outDir | Out-Null

# Clear stale captures from previous runs
Get-ChildItem $outDir -Filter "*.png" -ErrorAction SilentlyContinue | Remove-Item -Force -ErrorAction SilentlyContinue

Write-Host "==============================================================" -ForegroundColor Cyan
Write-Host "  Garmin AXIS Reference Capture Tool (Process-Locked)" -ForegroundColor Cyan
Write-Host "==============================================================" -ForegroundColor Cyan

$raw = & powershell -ExecutionPolicy Bypass -File $win32 -Action list -ProcessPattern $ProcessPattern
$wins = @()
if ($raw) {
  $parsed = $raw | ConvertFrom-Json
  if ($parsed -is [System.Array]) { $wins = $parsed } else { $wins = @($parsed) }
}

if ($wins.Count -eq 0) {
  Write-Host "No visible axis_simulator or PilotLauncher windows found!" -ForegroundColor Red
  exit 1
}

Write-Host "Detected Garmin AXIS Trainer windows:"
for ($i = 0; $i -lt $wins.Count; $i++) {
  $w = $wins[$i]
  Write-Host ("  [{0}] {1} | '{2}' ({3}x{4})" -f $i, $w.ProcessName, $w.Title, $w.ClientWidth, $w.ClientHeight) -ForegroundColor Yellow
}

$chosenIdx = 0
if ($wins.Count -gt 1) {
  $pick = Read-Host "Pick window index [0..$($wins.Count - 1)] (default 0)"
  if ($pick -match '^\d+$' -and [int]$pick -lt $wins.Count) { $chosenIdx = [int]$pick }
}
$targetHandle = $wins[$chosenIdx].Handle
Write-Host "Locked onto: [$chosenIdx] $($wins[$chosenIdx].ProcessName) '$($wins[$chosenIdx].Title)' ($($wins[$chosenIdx].ClientWidth)x$($wins[$chosenIdx].ClientHeight))" -ForegroundColor Green
Write-Host ""
Write-Host "NOTE: Make sure the AXIS Trainer window is NOT covered by PowerShell (move PowerShell to the side)." -ForegroundColor Cyan
Write-Host "Enter a short name for each screen (blank to quit):"
Write-Host ""

$idx = 1
while ($true) {
  $label = Read-Host "[$idx] Screen label (blank to finish)"
  if ([string]::IsNullOrWhiteSpace($label)) { break }
  $safe = ($label -replace '[^a-zA-Z0-9_-]', '_').ToLower()
  $file = Join-Path $outDir ("{0:D2}_{1}.png" -f $idx, $safe)
  & powershell -ExecutionPolicy Bypass -File $win32 -Action capture -ProcessPattern $ProcessPattern -Handle $targetHandle -OutPath $file
  $idx++
}

Write-Host "`nDone! Captures saved in: $outDir" -ForegroundColor Green
