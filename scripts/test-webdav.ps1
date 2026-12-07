param(
  [int]$Port = 8099,
  [string]$Token = 'tokentest123',
  [ValidateSet('protocol', 'readonly')]
  [string]$Mode = 'protocol'
)

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Net.Http
$base = "http://127.0.0.1:$Port/$Token"
$results = New-Object System.Collections.Generic.List[object]

function Invoke-Dav {
  param(
    [string]$Method,
    [string]$Url,
    [hashtable]$Headers = @{},
    [string]$Body = $null
  )
  $client = [System.Net.Http.HttpClient]::new()
  $client.Timeout = [TimeSpan]::FromSeconds(15)
  $request = [System.Net.Http.HttpRequestMessage]::new([System.Net.Http.HttpMethod]::new($Method), $Url)
  foreach ($key in $Headers.Keys) {
    [void]$request.Headers.TryAddWithoutValidation($key, $Headers[$key])
  }
  if (-not [string]::IsNullOrEmpty($Body)) {
    $request.Content = [System.Net.Http.StringContent]::new($Body, [System.Text.Encoding]::UTF8)
  }
  try {
    $response = $client.SendAsync($request).GetAwaiter().GetResult()
  } catch {
    $client.Dispose()
    return [pscustomobject]@{ Status = -1; Body = $_.Exception.Message; Dav = ''; LockToken = ''; ContentLength = -1 }
  }
  $text = $response.Content.ReadAsStringAsync().GetAwaiter().GetResult()
  $dav = ''
  $lock = ''
  $contentLength = -1
  if ($response.Headers.Contains('DAV')) { $dav = ($response.Headers.GetValues('DAV') -join ',') }
  if ($response.Headers.Contains('Lock-Token')) { $lock = ($response.Headers.GetValues('Lock-Token') -join ',') }
  if ($null -ne $response.Content.Headers.ContentLength) { $contentLength = $response.Content.Headers.ContentLength }
  $status = [int]$response.StatusCode
  $response.Dispose()
  $client.Dispose()
  return [pscustomobject]@{ Status = $status; Body = $text; Dav = $dav; LockToken = $lock; ContentLength = $contentLength }
}

function Assert {
  param([string]$Name, [bool]$Ok, [string]$Detail)
  $results.Add([pscustomobject]@{ Name = $Name; Ok = $Ok; Detail = $Detail })
  $label = if ($Ok) { 'PASS' } else { 'FAIL' }
  Write-Output "$label $Name :: $Detail"
}

if ($Mode -eq 'protocol') {
  $options = Invoke-Dav -Method 'OPTIONS' -Url "$base/"
  Assert 'OPTIONS' ($options.Status -eq 200) ("status {0}, dav '{1}'" -f $options.Status, $options.Dav)

  $propfind0 = Invoke-Dav -Method 'PROPFIND' -Url "$base/" -Headers @{ Depth = '0' }
  Assert 'PROPFIND depth 0' ($propfind0.Status -eq 207 -and $propfind0.Body.Contains('collection')) ("status {0}" -f $propfind0.Status)

  $propfind1 = Invoke-Dav -Method 'PROPFIND' -Url "$base/" -Headers @{ Depth = '1' }
  Assert 'PROPFIND depth 1' ($propfind1.Status -eq 207 -and $propfind1.Body.Contains('D:response')) ("status {0}, {1} response" -f $propfind1.Status, ([regex]::Matches($propfind1.Body, '<D:response>').Count))

  $put = Invoke-Dav -Method 'PUT' -Url "$base/note.txt" -Body 'halo'
  Assert 'PUT file baru' ($put.Status -eq 201) ("status {0}" -f $put.Status)

  $get = Invoke-Dav -Method 'GET' -Url "$base/note.txt"
  Assert 'GET isi file' ($get.Status -eq 200 -and $get.Body -eq 'halo') ("status {0}, isi '{1}'" -f $get.Status, $get.Body)

  $head = Invoke-Dav -Method 'HEAD' -Url "$base/note.txt"
  Assert 'HEAD panjang' ($head.Status -eq 200 -and $head.ContentLength -eq 4) ("status {0}, length {1}" -f $head.Status, $head.ContentLength)

  $range = Invoke-Dav -Method 'GET' -Url "$base/note.txt" -Headers @{ Range = 'bytes=0-1' }
  Assert 'GET range' ($range.Status -eq 206 -and $range.Body -eq 'ha') ("status {0}, isi '{1}'" -f $range.Status, $range.Body)

  # Bersihkan sisa run sebelumnya supaya skrip bisa dijalankan berulang.
  $null = Invoke-Dav -Method 'DELETE' -Url "$base/sub"
  $mkcol = Invoke-Dav -Method 'MKCOL' -Url "$base/sub"
  Assert 'MKCOL folder' ($mkcol.Status -eq 201) ("status {0}" -f $mkcol.Status)

  $move = Invoke-Dav -Method 'MOVE' -Url "$base/note.txt" -Headers @{ Destination = "$base/sub/note.txt"; Overwrite = 'T' }
  $moved = Invoke-Dav -Method 'GET' -Url "$base/sub/note.txt"
  $old = Invoke-Dav -Method 'GET' -Url "$base/note.txt"
  Assert 'MOVE memindahkan' (($move.Status -in 201, 204) -and $moved.Status -eq 200 -and $old.Status -eq 404) ("move {0}, baru {1}, lama {2}" -f $move.Status, $moved.Status, $old.Status)

  $copy = Invoke-Dav -Method 'COPY' -Url "$base/sub/note.txt" -Headers @{ Destination = "$base/salinan.txt"; Overwrite = 'T' }
  $copied = Invoke-Dav -Method 'GET' -Url "$base/salinan.txt"
  Assert 'COPY menyalin' (($copy.Status -in 201, 204) -and $copied.Status -eq 200 -and $copied.Body -eq 'halo') ("copy {0}, salinan {1}" -f $copy.Status, $copied.Status)

  $delete = Invoke-Dav -Method 'DELETE' -Url "$base/salinan.txt"
  $gone = Invoke-Dav -Method 'GET' -Url "$base/salinan.txt"
  Assert 'DELETE menghapus' ($delete.Status -eq 204 -and $gone.Status -eq 404) ("delete {0}, sesudah {1}" -f $delete.Status, $gone.Status)

  $lock = Invoke-Dav -Method 'LOCK' -Url "$base/sub/note.txt"
  Assert 'LOCK memberi token' ($lock.Status -eq 200 -and $lock.LockToken.Length -gt 0) ("status {0}, token '{1}'" -f $lock.Status, $lock.LockToken)

  $unlock = Invoke-Dav -Method 'UNLOCK' -Url "$base/sub/note.txt" -Headers @{ 'Lock-Token' = $lock.LockToken }
  Assert 'UNLOCK' ($unlock.Status -eq 204) ("status {0}" -f $unlock.Status)

  $propPatch = Invoke-Dav -Method 'PROPPATCH' -Url "$base/sub/note.txt" -Body '<?xml version="1.0"?><D:propertyupdate xmlns:D="DAV:"><D:set><D:prop><D:getlastmodified>Thu, 01 Jan 2026 00:00:00 GMT</D:getlastmodified></D:prop></D:set></D:propertyupdate>'
  Assert 'PROPPATCH diterima' ($propPatch.Status -eq 207) ("status {0}" -f $propPatch.Status)

  $wrong = Invoke-Dav -Method 'GET' -Url "http://127.0.0.1:$Port/tokensalah/note.txt"
  Assert 'Token salah ditolak' ($wrong.Status -ne 200) ("status {0}" -f $wrong.Status)

  $traversal = Invoke-Dav -Method 'GET' -Url "$base/..%2F..%2Fwindows%2Fwin.ini"
  Assert 'Path traversal ditolak' ($traversal.Status -ne 200) ("status {0}" -f $traversal.Status)

  $missing = Invoke-Dav -Method 'GET' -Url "$base/tidak-ada.txt"
  Assert 'File tidak ada = 404' ($missing.Status -eq 404) ("status {0}" -f $missing.Status)

  $patch = Invoke-Dav -Method 'PATCH' -Url "$base/note.txt" -Body 'x'
  Assert 'Metode tak didukung = 405' ($patch.Status -eq 405) ("status {0}" -f $patch.Status)

  $recursiveDelete = Invoke-Dav -Method 'DELETE' -Url "$base/sub"
  Assert 'DELETE folder rekursif' ($recursiveDelete.Status -eq 204) ("status {0}" -f $recursiveDelete.Status)
}

if ($Mode -eq 'readonly') {
  $get = Invoke-Dav -Method 'GET' -Url "$base/isi.txt"
  Assert 'Mode hanya baca: GET tetap jalan' ($get.Status -eq 200) ("status {0}" -f $get.Status)

  $put = Invoke-Dav -Method 'PUT' -Url "$base/baru.txt" -Body 'x'
  Assert 'Mode hanya baca: PUT ditolak' ($put.Status -eq 403) ("status {0}" -f $put.Status)

  $delete = Invoke-Dav -Method 'DELETE' -Url "$base/isi.txt"
  Assert 'Mode hanya baca: DELETE ditolak' ($delete.Status -eq 403) ("status {0}" -f $delete.Status)

  $mkcol = Invoke-Dav -Method 'MKCOL' -Url "$base/folder"
  Assert 'Mode hanya baca: MKCOL ditolak' ($mkcol.Status -eq 403) ("status {0}" -f $mkcol.Status)
}

$failed = $results | Where-Object { -not $_.Ok }
Write-Output ("`n{0}/{1} lulus (mode {2})" -f ($results.Count - $failed.Count), $results.Count, $Mode)
if ($failed.Count -gt 0) {
  Write-Output 'GAGAL:'
  foreach ($item in $failed) { Write-Output ("  - {0}: {1}" -f $item.Name, $item.Detail) }
  exit 1
}
