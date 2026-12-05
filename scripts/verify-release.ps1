# Verifikasi akhir r-drive memakai toolchain MSVC di path default.
# 1. Cek lokasi Visual Studio dan WebClient
# 2. Build ulang aplikasi + installer NSIS
# 3. Build server WebDAV uji (davtest) dengan MSVC
# 4. Uji rantai net use: pasang drive, baca, tulis, hapus, lepas

$ErrorActionPreference = 'Continue'
$root = 'D:\lan-folder-share\r-drive'
$logDir = Join-Path $root 'build-logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'verify-release.log'

function Say([string]$message) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $message
  Write-Output $line
  Add-Content -Path $log -Value $line
}

"=== verifikasi mulai $(Get-Date -Format o) ===" | Set-Content $log

Say 'Langkah 1: cek lingkungan'
$vswhere = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe'
$instances = & $vswhere -all -products * -property installationPath 2>$null
Say ("instance VS: {0}" -f (($instances | Where-Object { $_ }) -join ' | '))
Say ("C:\Program masih ada: {0}" -f (Test-Path 'C:\Program'))
Say ("WebClient: {0}" -f (Get-Service WebClient).Status)

$msvc = $null
foreach ($candidate in @('C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools', 'C:\Program')) {
  $link = Get-ChildItem (Join-Path $candidate 'VC\Tools\MSVC\*\bin\Hostx64\x64\link.exe') -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1
  if ($link) { $msvc = $link.Directory.FullName.Replace('\bin\Hostx64\x64', ''); break }
}
if (-not $msvc) { Say 'GAGAL: MSVC tidak ditemukan'; exit 1 }
Say "MSVC: $msvc"

$sdkRoot = 'C:\Program Files (x86)\Windows Kits\10'
$sdkVersion = (Get-ChildItem "$sdkRoot\Lib" -Directory | Where-Object { Test-Path "$($_.FullName)\um\x64\kernel32.lib" } |
  Sort-Object Name -Descending | Select-Object -First 1).Name
Say "Windows SDK: $sdkVersion"

$env:PATH = "$msvc\bin\Hostx64\x64;$env:USERPROFILE\.bun\bin;$env:USERPROFILE\.cargo\bin;$env:PATH"
$env:INCLUDE = @(
  "$msvc\include"
  "$sdkRoot\Include\$sdkVersion\ucrt"
  "$sdkRoot\Include\$sdkVersion\um"
  "$sdkRoot\Include\$sdkVersion\shared"
  "$sdkRoot\Include\$sdkVersion\winrt"
) -join ';'
$env:LIB = @(
  "$msvc\lib\x64"
  "$sdkRoot\Lib\$sdkVersion\ucrt\x64"
  "$sdkRoot\Lib\$sdkVersion\um\x64"
) -join ';'

Say 'Langkah 2: build ulang aplikasi'
Set-Location $root
& bun run tauri build *> "$env:TEMP\tauri-build3.log"
$buildCode = $LASTEXITCODE
Say "tauri build exit: $buildCode"
Get-Content "$env:TEMP\tauri-build3.log" | Select-Object -Last 8 | ForEach-Object { Say "  $_" }
if ($buildCode -ne 0) { Say 'GAGAL: build aplikasi'; exit 1 }

$exe = Join-Path $root 'src-tauri\target\release\r-drive.exe'
$installer = Join-Path $root 'src-tauri\target\release\bundle\nsis\r-drive_0.1.0_x64-setup.exe'
Say ("exe: {0} ({1:N2} MB)" -f $exe, ((Get-Item $exe).Length / 1MB))
Say ("installer: {0} ({1:N2} MB)" -f $installer, ((Get-Item $installer).Length / 1MB))
Say ("sha256 exe: {0}" -f (Get-FileHash $exe -Algorithm SHA256).Hash)
Say ("sha256 installer: {0}" -f (Get-FileHash $installer -Algorithm SHA256).Hash)

Say 'Langkah 3: build server uji davtest dengan MSVC'
& cargo build --manifest-path (Join-Path $root 'src-tauri\davtest\Cargo.toml') *> "$env:TEMP\davtest-build.log"
$davCode = $LASTEXITCODE
Say "davtest build exit: $davCode"
Get-Content "$env:TEMP\davtest-build.log" | Select-Object -Last 5 | ForEach-Object { Say "  $_" }
if ($davCode -ne 0) { Say 'GAGAL: build davtest'; exit 1 }

Say 'Langkah 4: uji rantai net use'
& powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $root 'scripts\test-mount.ps1') 2>&1 |
  ForEach-Object { Say "  $_" }
$mountCode = $LASTEXITCODE
Say "uji net use exit: $mountCode"

Say ("=== selesai $(Get-Date -Format o) ===")
if ($mountCode -ne 0) { exit 1 }
