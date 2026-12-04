$ErrorActionPreference = 'Stop'
$env:PATH = "$env:USERPROFILE\.bun\bin;$env:USERPROFILE\.cargo\bin;$env:PATH"

# Cari toolchain MSVC. vswhere bisa menunjuk lokasi yang salah, jadi diperiksa manual.
$msvcRoots = @()
$vswhere = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe'
if (Test-Path $vswhere) {
  $found = & $vswhere -latest -products * -property installationPath 2>$null
  foreach ($item in $found) { if ($item) { $msvcRoots += $item } }
}
$msvcRoots += 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools'
$msvcRoots += 'C:\Program'

$msvc = $null
foreach ($root in $msvcRoots) {
  $link = Get-ChildItem (Join-Path $root 'VC\Tools\MSVC\*\bin\Hostx64\x64\link.exe') -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($link) { $msvc = Split-Path (Split-Path (Split-Path (Split-Path $link.FullName))) ; break }
}
if (-not $msvc) {
  Write-Output 'Toolchain MSVC tidak ditemukan. Pasang lewat scripts\install-vs-buildtools.cmd dulu.'
  exit 2
}
Write-Output "MSVC: $msvc"

$sdk = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\Lib\*\um\x64\kernel32.lib' -ErrorAction SilentlyContinue |
  Sort-Object FullName -Descending | Select-Object -First 1
if (-not $sdk) { Write-Output 'Windows SDK tidak ditemukan.'; exit 2 }
$sdkVersion = Split-Path (Split-Path (Split-Path (Split-Path $sdk.FullName)))
$sdkRoot = 'C:\Program Files (x86)\Windows Kits\10'
Write-Output "Windows SDK: $sdkVersion"

$env:PATH = "$msvc\bin\Hostx64\x64;$env:PATH"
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

$log = Join-Path $env:TEMP 'rdrive-tauri-build.log'
"=== tauri build mulai $(Get-Date -Format o) ===" | Set-Content $log
Set-Location 'D:\lan-folder-share\r-drive'
& bun run tauri build 2>&1 | Tee-Object -FilePath $log -Append
$code = $LASTEXITCODE
"=== exit $code ===" | Add-Content $log
Write-Output "=== exit $code ==="
Get-Content $log | Select-Object -Last 25

$bundle = 'D:\lan-folder-share\r-drive\src-tauri\target\release\bundle\nsis'
if (Test-Path $bundle) {
  Get-ChildItem $bundle -File | Select-Object Name, @{ Name = 'MB'; Expression = { [math]::Round($_.Length / 1MB, 1) } } | Format-Table -AutoSize
}
$exe = 'D:\lan-folder-share\r-drive\src-tauri\target\release\r-drive.exe'
if (Test-Path $exe) {
  Write-Output ("exe: {0:N1} MB" -f ((Get-Item $exe).Length / 1MB))
}
exit $code
