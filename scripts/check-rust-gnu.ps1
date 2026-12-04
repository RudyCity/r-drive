$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'
$env:PATH = "$env:USERPROFILE\.cargo\bin;$env:USERPROFILE\.bun\bin;$env:PATH"
$log = Join-Path $env:TEMP 'rdrive-rust-gnu.log'
"=== rust gnu check start $(Get-Date -Format o) ===" | Set-Content $log

# 1. Toolchain GNU (host + target GNU, supaya build script tidak butuh link.exe MSVC)
& rustup toolchain install stable-x86_64-pc-windows-gnu --profile minimal --no-self-update 2>&1 | Add-Content $log
"=== toolchain exit $LASTEXITCODE ===" | Add-Content $log

# 2. MinGW-w64 portable dari winlibs (tanpa admin)
$api = 'https://api.github.com/repos/brechtsanders/winlibs_mingw/releases/latest'
$release = Invoke-RestMethod -Uri $api -Headers @{ 'User-Agent' = 'dsh-agent' } -ErrorAction Stop
$asset = $release.assets | Where-Object { $_.name -match 'x86_64.*posix.*gcc.*\.zip$' -and $_.name -match 'ucrt' } | Select-Object -First 1
if (-not $asset) { $asset = $release.assets | Where-Object { $_.name -match 'x86_64.*\.zip$' } | Select-Object -First 1 }
"asset: $($asset.name)" | Add-Content $log
$zip = Join-Path $env:TEMP 'mingw.zip'
if (-not (Test-Path $zip)) {
  Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $zip -UseBasicParsing
}
"downloaded $((Get-Item $zip).Length) bytes" | Add-Content $log
$dest = Join-Path $env:USERPROFILE 'mingw64'
if (Test-Path $dest) { Remove-Item $dest -Recurse -Force }
$stage = Join-Path $env:TEMP 'mingw-stage'
if (Test-Path $stage) { Remove-Item $stage -Recurse -Force }
Expand-Archive -Path $zip -DestinationPath $stage -Force
$inner = Get-ChildItem $stage -Directory | Select-Object -First 1
Move-Item $inner.FullName $dest
"mingw at $dest" | Add-Content $log

$env:PATH = "$dest\bin;$env:PATH"
& gcc --version 2>&1 | Select-Object -First 1 | Add-Content $log

# 3. cargo check dengan host GNU
Push-Location 'D:\lan-folder-share\r-drive\src-tauri'
& cargo +stable-x86_64-pc-windows-gnu check 2>&1 | Add-Content $log
$code = $LASTEXITCODE
Pop-Location
"=== cargo check exit $code ===" | Add-Content $log
Get-Content $log | Select-Object -Last 40
