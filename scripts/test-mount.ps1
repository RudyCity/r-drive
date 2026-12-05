param(
  [int]$Port = 8099,
  [string]$Token = 'tokentest123',
  [string]$Drive = 'G',
  [string]$Root = (Join-Path $env:TEMP 'rdrive-davtest-root')
)

$ErrorActionPreference = 'Stop'
$results = New-Object System.Collections.Generic.List[object]

function Assert {
  param([string]$Name, [bool]$Ok, [string]$Detail)
  $results.Add([pscustomobject]@{ Name = $Name; Ok = $Ok; Detail = $Detail })
  Write-Output ("{0} {1} :: {2}" -f $(if ($Ok) { 'PASS' } else { 'FAIL' }), $Name, $Detail)
}

$service = Get-Service WebClient -ErrorAction SilentlyContinue
if ($null -eq $service -or $service.Status -ne 'Running') {
  Write-Output 'FAIL Layanan WebClient belum berjalan (butuh admin sekali).'
  exit 2
}
Write-Output "WebClient: $($service.Status)"

New-Item -ItemType Directory -Force -Path $Root | Out-Null
Set-Content -Path (Join-Path $Root 'isi.txt') -Value 'konten awal' -NoNewline

$exe = 'D:\lan-folder-share\r-drive\src-tauri\davtest\target\debug\davtest.exe'
if (-not (Test-Path $exe)) {
  Write-Output 'davtest.exe belum dibangun. Jalankan: cd src-tauri/davtest; cargo build'
  exit 2
}

$server = Start-Process -FilePath $exe -ArgumentList @($Root, $Port, $Token) -PassThru -WindowStyle Hidden
for ($i = 0; $i -lt 60; $i++) {
  try { $client = [System.Net.Sockets.TcpClient]::new('127.0.0.1', $Port); $client.Close(); break } catch { Start-Sleep -Milliseconds 200 }
}

try {
  $unc = "\\127.0.0.1@$Port\$Token"
  $mountPoint = "${Drive}:"
  $mount = & net.exe use $mountPoint $unc /persistent:no 2>&1 | Out-String
  Assert 'net use memasang drive' ($LASTEXITCODE -eq 0) (($mount.Trim() -replace '\s+', ' '))

  if ($LASTEXITCODE -eq 0) {
    Assert 'Drive bisa dibuka' (Test-Path "${mountPoint}\") "Test-Path ${mountPoint}\"
    $listing = & cmd.exe /c "dir $mountPoint\ /b" 2>&1 | Out-String
    Assert 'Isi folder terbaca lewat drive' ($listing -match 'isi.txt') (($listing.Trim() -replace '\s+', ' '))

    $content = & cmd.exe /c "type $mountPoint\isi.txt" 2>&1 | Out-String
    Assert 'Isi berkas benar lewat drive' ($content.Trim() -eq 'konten awal') $content.Trim()

    Set-Content -Path "${mountPoint}\baru.txt" -Value 'dari drive' -NoNewline
    $onDisk = Join-Path $Root 'baru.txt'
    Assert 'Tulis lewat drive sampai ke folder asli' ((Test-Path $onDisk) -and ((Get-Content $onDisk -Raw).Trim() -eq 'dari drive')) "cek $onDisk"

    Remove-Item -Path "${mountPoint}\baru.txt" -Force
    Assert 'Hapus lewat drive dihapus di folder asli' (-not (Test-Path $onDisk)) 'baru.txt hilang'

    $unmount = & net.exe use $mountPoint /delete /y 2>&1 | Out-String
    Assert 'net use /delete melepas drive' ($LASTEXITCODE -eq 0 -and -not (Test-Path "${mountPoint}\")) (($unmount.Trim() -replace '\s+', ' '))
  }
} finally {
  if (Test-Path "${Drive}:\") {
    & net.exe use "${Drive}:" /delete /y 2>&1 | Out-Null
  }
  Stop-Process -Id $server.Id -Force -ErrorAction SilentlyContinue
}

$failed = $results | Where-Object { -not $_.Ok }
Write-Output ("`n{0}/{1} lulus" -f ($results.Count - $failed.Count), $results.Count)
if ($failed.Count -gt 0) {
  Write-Output 'GAGAL:'
  foreach ($item in $failed) { Write-Output ("  - {0}: {1}" -f $item.Name, $item.Detail) }
  exit 1
}
exit 0
