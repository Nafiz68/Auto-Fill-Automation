$ErrorActionPreference = "Stop"

$chromeCandidates = @(
  "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
  "$env:ProgramFiles(x86)\Google\Chrome\Application\chrome.exe",
  "$env:LocalAppData\Google\Chrome\Application\chrome.exe"
)

$chromePath = $chromeCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $chromePath) {
  Write-Error "Google Chrome not found. Install Chrome first or edit this script with your chrome.exe path."
  exit 1
}

$projectRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$cdpProfile = Join-Path $projectRoot ".chrome-cdp-profile"

if (-not (Test-Path $cdpProfile)) {
  New-Item -ItemType Directory -Path $cdpProfile | Out-Null
}

Start-Process -FilePath $chromePath -ArgumentList @(
  "--remote-debugging-address=127.0.0.1",
  "--remote-debugging-port=9222",
  "--user-data-dir=$cdpProfile"
)

Write-Host "Chrome started in CDP mode on http://127.0.0.1:9222"
Write-Host "Sign in once in that Chrome window, then run this app and start autofill."
