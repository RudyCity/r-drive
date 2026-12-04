# Pasang Visual Studio Build Tools (workload C++ + Windows SDK) untuk membangun r-drive.
# Jalankan lewat install-vs-buildtools.cmd (double-click) atau PowerShell sebagai Administrator.

$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$admin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole(
  [Security.Principal.WindowsBuiltInRole]::Administrator
)
if (-not $admin) {
  Write-Output 'Butuh hak Administrator. Double-click install-vs-buildtools.cmd supaya UAC muncul.'
  exit 1
}

$installPath = 'C:\Program Files (x86)\Microsoft Visual Studio\2022\BuildTools'
$installer = Join-Path $env:TEMP 'vs_buildtools.exe'
if (-not (Test-Path $installer)) {
  Write-Output 'Mengunduh installer Build Tools (sekitar 4 MB)...'
  Invoke-WebRequest -Uri 'https://aka.ms/vs/17/release/vs_buildtools.exe' -OutFile $installer -UseBasicParsing
}

Write-Output 'Memasang workload VCTools + Windows SDK.'
Write-Output 'Unduhan 3 sampai 5 GB, perkiraan 10 sampai 20 menit. Jendela progres akan terbuka.'
Write-Output ''

# Catatan: Start-Process memecah argumen pada spasi, jadi satu string dengan kutip
# sendiri. Path instalasi sengaja tidak diberikan supaya installer memakai default;
# percobaan sebelumnya memakai --installPath dan mendarat di "C:\Program".
$argumentLine = '--passive --wait --norestart --nocache ' +
  '--add Microsoft.VisualStudio.Workload.VCTools ' +
  '--add Microsoft.VisualStudio.Component.VC.Tools.x86.x64 ' +
  '--includeRecommended'
$process = Start-Process -FilePath $installer -ArgumentList $argumentLine -PassThru -Wait
Write-Output "Installer selesai dengan exit code $($process.ExitCode)."
Write-Output ''

$vswhere = 'C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe'
if (Test-Path $vswhere) {
  $found = & $vswhere -latest -products * -property installationPath
  foreach ($item in $found) {
    if (-not $item) { continue }
    $link = Get-ChildItem (Join-Path $item 'VC\Tools\MSVC\*\bin\Hostx64\x64\link.exe') -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($link) {
      Write-Output "Build Tools terpasang di: $item"
      Write-Output "Linker MSVC siap: $($link.FullName)"
      Write-Output ''
      Write-Output 'Langkah berikutnya di D:\lan-folder-share\r-drive:'
      Write-Output '  bun run tauri build'
      exit 0
    }
  }
}
Write-Output 'link.exe belum terdeteksi. Periksa log dd_setup_*_errors.log di folder temp.'
exit 1
