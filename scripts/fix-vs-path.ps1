# Perbaiki lokasi Build Tools: pasang instance bersih di path default, lalu
# hapus instance yang salah. Jalankan lewat fix-vs-path.cmd (double-click).
# Semua langkah butuh hak Administrator.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator
)
if (-not $admin) {
  Write-Output 'Butuh Administrator. Double-click fix-vs-path.cmd supaya UAC muncul.'
  exit 1
}

$defaultPath = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools'
$installer = Join-Path $env:TEMP 'vs_buildtools.exe'
if (-not (Test-Path $installer)) {
  Write-Output 'Mengunduh installer Build Tools...'
  Invoke-WebRequest -Uri 'https://aka.ms/vs/17/release/vs_buildtools.exe' -OutFile $installer -UseBasicParsing
}

function Find-Linker([string]$root) {
  if (-not (Test-Path $root)) { return $null }
  $link = Get-ChildItem (Join-Path $root 'VC\Tools\MSVC\*\bin\Hostx64\x64\link.exe') -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1
  if ($link) { return $link.FullName }
  return $null
}

# Langkah 1: pasang instance bersih di path default.
$already = Find-Linker $defaultPath
if ($already) {
  Write-Output "Instance di path default sudah ada: $already"
} else {
  Write-Output 'Langkah 1: memasang Build Tools ke path default.'
  Write-Output 'Unduhan beberapa GB, perkiraan 10 sampai 20 menit. Jendela progres akan terbuka.'
  $argumentLine = '--passive --wait --norestart --nocache ' +
    '--add Microsoft.VisualStudio.Workload.VCTools ' +
    '--add Microsoft.VisualStudio.Component.VC.Tools.x86.x64 ' +
    '--includeRecommended'
  $process = Start-Process -FilePath $installer -ArgumentList $argumentLine -PassThru -Wait
  Write-Output "Installer selesai dengan exit code $($process.ExitCode)."
}

$fresh = Find-Linker $defaultPath
if (-not $fresh) {
  $fresh = Find-Linker 'C:\Program'
}
if (-not $fresh) {
  Write-Output 'GAGAL: link.exe belum ditemukan. Periksa log dd_setup_*_errors.log di folder temp.'
  exit 1
}

if ($fresh -like "$defaultPath*") {
  Write-Output "Langkah 2: instance baru siap di path default."
  Write-Output "  link.exe: $fresh"
} else {
  Write-Output "PERINGATAN: instance baru belum di path default; linker masih di: $fresh"
  Write-Output 'Tidak ada yang dihapus. Jalankan skrip ini sekali lagi.'
  exit 1
}

# Langkah 2: hapus instance salah yang terdaftar di C:\Program.
$brokenLink = Find-Linker 'C:\Program'
if ($brokenLink) {
  Write-Output 'Langkah 3: menghapus instance salah di C:\Program.'
  $setup = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\setup.exe'
  if (Test-Path $setup) {
    $remove = Start-Process -FilePath $setup `
      -ArgumentList 'uninstall --installPath "C:\Program" --quiet --norestart --wait' `
      -PassThru -Wait
    Write-Output "Uninstall exit code: $($remove.ExitCode)"
  } else {
    Write-Output "setup.exe tidak ditemukan di $setup"
  }
}

if (Find-Linker 'C:\Program') {
  Write-Output 'Instance lama masih ada. Hapus lewat Settings > Apps > Visual Studio Installer.'
} else {
  Write-Output 'Instance lama sudah bersih.'
}

# Langkah 3: nyalakan layanan WebDAV Windows supaya drive bisa dipetakan.
Write-Output ''
Write-Output 'Langkah 4: menyalakan layanan WebClient.'
& sc.exe config WebClient start= auto | Out-Null
& net.exe start WebClient | Out-Null
$service = Get-Service WebClient -ErrorAction SilentlyContinue
Write-Output "Status WebClient: $($service.Status)"

Write-Output ''
Write-Output 'Selesai. Kembali ke D:\lan-folder-share\r-drive lalu jalankan:'
Write-Output '  bun run tauri build'
