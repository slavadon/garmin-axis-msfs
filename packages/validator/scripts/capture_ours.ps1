param(
  [string]$Url = 'http://127.0.0.1:18116/',
  [string]$OutPath = 'captures\ours.png',
  [int]$Width = 1280,
  [int]$Height = 800
)

$dir = Split-Path -Parent $OutPath
if ($dir -and -not (Test-Path $dir)) { New-Item -ItemType Directory -Force -Path $dir | Out-Null }
$absOut = [System.IO.Path]::GetFullPath($OutPath)

$browser = @(
  "C:\Program Files\Google\Chrome\Application\chrome.exe",
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $browser) {
  Write-Error "Neither Chrome nor Edge found."
  exit 1
}

$tmpProfile = Join-Path $env:TEMP ("axis-capture-" + [guid]::NewGuid().ToString("N"))
New-Item -ItemType Directory -Force -Path $tmpProfile | Out-Null
try {
  $argsList = @(
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--user-data-dir=$tmpProfile",
    "--window-size=$Width,$Height",
    "--screenshot=$absOut",
    $Url
  )
  Start-Process -FilePath $browser -ArgumentList $argsList -Wait -NoNewWindow
  if (Test-Path $absOut) {
    [PSCustomObject]@{ ok = $true; path = $absOut; width = $Width; height = $Height } | ConvertTo-Json -Compress
  } else {
    Write-Error "Screenshot was not created at $absOut"
    exit 1
  }
} finally {
  Remove-Item -Recurse -Force $tmpProfile -ErrorAction SilentlyContinue
}
