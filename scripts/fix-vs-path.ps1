# Perbaiki lokasi Build Tools: hapus instance salah, pasang ulang di path default.
# Jalankan lewat fix-vs-path.cmd (double-click, pilih Yes pada UAC).
#
# Kenapa harus dihapus dulu: kalau instance Build Tools sudah terdaftar, bootstrapper
# menjalankan mode finalizeInstall dan keluar tanpa memasang instance baru, sehingga
# path tidak pernah berubah.

$ErrorActionPreference = 'Continue'
$ProgressPreference = 'SilentlyContinue'

$logDir = 'D:\lan-folder-share\r-drive\build-logs'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
$log = Join-Path $logDir 'fix-vs-path.log'
Start-Transcript -Path $log -Append | Out-Null

function Say([string]$message) { Write-Output $message }

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator
)
if (-not $admin) {
  Say 'Butuh Administrator. Double-click fix-vs-path.cmd supaya UAC muncul.'
  Stop-Transcript | Out-Null
  exit 1
}

$defaultPath = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools'
$brokenPath = 'C:\Program'
$installer = Join-Path $env:TEMP 'vs_buildtools.exe'
$setupExe = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\setup.exe'

function Find-Linker([string]$root) {
  if (-not (Test-Path $root)) { return $null }
  $link = Get-ChildItem (Join-Path $root 'VC\Tools\MSVC\*\bin\Hostx64\x64\link.exe') -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending | Select-Object -First 1
  if ($link) { return $link.FullName }
  return $null
}

Say "=== mulai $(Get-Date -Format o) ==="
Say "instance default sekarang: $(Find-Linker $defaultPath)"
Say "instance salah sekarang  : $(Find-Linker $brokenPath)"

# Tahap 1: hapus instance salah di C:\Program.
$broken = Find-Linker $brokenPath
if ($broken) {
  Say ''
  Say 'Tahap 1: menghapus instance salah di C:\Program.'
  Say 'Jendela progres uninstall akan terbuka.'
  if (Test-Path $setupExe) {
    $uninstall = Start-Process -FilePath $setupExe `
      -ArgumentList 'uninstall --installPath "C:\Program" --quiet --norestart' `
      -PassThru -Wait
    Say "uninstall exit code: $($uninstall.ExitCode)"
  } else {
    Say "setup.exe tidak ditemukan: $setupExe"
  }
  for ($i = 0; $i -lt 60; $i++) {
    if (-not (Find-Linker $brokenPath)) { break }
    Start-Sleep -Seconds 10
    Say "  menunggu penghapusan... $($i * 10) detik"
  }
  if (Find-Linker $brokenPath) {
    Say 'PERINGATAN: instance lama belum hilang. Pemasangan akan dibuat berdampingan.'
  } else {
    Say 'Instance lama sudah terhapus.'
  }
} else {
  Say 'Tidak ada instance salah, lanjut.'
}

# Tahap 2: pasang bersih di path default.
if (-not (Find-Linker $defaultPath)) {
  Say ''
  Say 'Tahap 2: memasang Build Tools di path default.'
  Say 'Unduhan beberapa GB, perkiraan 10 sampai 20 menit.'
  if (-not (Test-Path $installer)) {
    Say 'Mengunduh installer...'
    Invoke-WebRequest -Uri 'https://aka.ms/vs/17/release/vs_buildtools.exe' -OutFile $installer -UseBasicParsing
  }
  $arguments = '--passive --wait --norestart --nocache ' +
    '--add Microsoft.VisualStudio.Workload.VCTools ' +
    '--add Microsoft.VisualStudio.Component.VC.Tools.x86.x64 ' +
    '--includeRecommended'
  if (Find-Linker $brokenPath) {
    # Instance lama masih ada, jadi path tujuan harus eksplisit dan dikutip.
    $arguments += ' --installPath "C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools"'
  }
  $install = Start-Process -FilePath $installer -ArgumentList $arguments -PassThru -Wait
  Say "installer exit code: $($install.ExitCode)"
} else {
  Say 'Instance default sudah ada, tidak perlu memasang.'
}

# Tahap 3: verifikasi.
Say ''
Say 'Tahap 3: verifikasi.'
$final = Find-Linker $defaultPath
if ($final) {
  Say "SELESAI. Linker di path default: $final"
} else {
  Say "GAGAL: link.exe tidak ada di $defaultPath"
  Say "link.exe di C:\Program: $(Find-Linker $brokenPath)"
  Say "Log installer: $env:TEMP\dd_setup_*_errors.log"
}

# Tahap 4: nyalakan layanan WebDAV Windows.
Say ''
Say 'Tahap 4: menyalakan layanan WebClient.'
& sc.exe config WebClient start= auto | Out-Null
& net.exe start WebClient | Out-Null
$service = Get-Service WebClient -ErrorAction SilentlyContinue
Say "Status WebClient: $($service.Status)"
Say "=== selesai $(Get-Date -Format o), log: $log ==="

Stop-Transcript | Out-Null
if (-not (Find-Linker $defaultPath)) { exit 1 }
