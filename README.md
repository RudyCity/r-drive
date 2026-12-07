# r-drive

Bagikan folder di PC A, lalu pakai sebagai drive di PC B lewat jaringan lokal.
Bisa banyak folder sekaligus, dan hasilnya bisa dipasang sebagai beberapa drive.
Dua arah: PC B juga bisa membagikan foldernya ke PC A.

![r-drive di mode demo](docs/desktop-light.png)

Aplikasi Windows dengan Tauri v2, React, dan Rust. Satu aplikasi untuk dua peran,
tinggal pilih panel yang dipakai. Semua teks antarmuka berbahasa Indonesia.

## Kenapa

Folder yang ingin dibuka sering ada di PC lain: arsip di laptop lama, folder kerja di
PC kantor, atau disk eksternal yang menempel ke satu mesin. Share Windows menuntut akun
dan kadang diblokir kebijakan jaringan. Layanan cloud menuntut internet, dan file
keluar dari LAN.

r-drive memasang folder itu sebagai huruf drive. Setelah terpasang, Explorer dan
aplikasi apa pun membukanya seperti drive lokal. Tidak ada unggahan ke server luar.

## Cara kerja

- Sisi bagikan menjalankan server WebDAV di Rust (axum). Yang dibuka hanya folder yang
  dipilih, di port yang ditentukan, default 8020. Token sesi adalah segmen path pertama,
  jadi tanpa token yang benar server menjawab 404.
- Satu folder satu sesi. Beberapa folder berarti beberapa port (8020, 8021, dan seterusnya),
  masing-masing dengan token dan kode pairing sendiri.
- Token tidak lagi ikut disiarkan. Beacon LAN hanya membawa nama, port, dan nama folder.
  PC tujuan menukar token lewat kode pairing 6 digit yang tampil di panel Bagikan.
- Sisi pakai memanggil `net use` ke alamat `\\host@port\token`. Windows menampilkannya
  sebagai huruf drive biasa.
- Penemuan share memakai UDP broadcast ke port 47823. Jaringan yang memblokir broadcast
  tetap bisa memakai isian alamat manual.

Metode WebDAV yang dilayani: OPTIONS, PROPFIND, GET, HEAD, PUT, MKCOL, DELETE, MOVE,
COPY, PROPPATCH, LOCK, UNLOCK, termasuk permintaan Range untuk file besar.

## Yang bisa dilakukan

- Pilih beberapa folder lewat satu manajer: tambah folder, Mulai, Hentikan, Ubah, atau Hapus
  dari daftar. Tiap folder punya port dan mode sendiri.
- **Ubah** mengganti path folder, port, mode baca tulis, siaran LAN, dan batas IP. Kalau folder
  sedang berjalan, sesinya dihentikan dulu lalu kartu tetap di daftar dengan status berhenti.
- Folder yang path-nya hilang ditandai **folder tidak ditemukan** dan tombol Mulai dinonaktifkan.
  Pemeriksaan jalan saat aplikasi dibuka, saat daftar berubah, saat jendela kembali fokus, dan
  pada interval yang bisa diatur (5 sampai 3600 detik, default 30). Kalau folder yang sedang
  dibagikan hilang, Windows menampilkan notifikasi dengan tombol **Buka**; klik tombol atau
  body toast membuka jendela dan menyorot kartunya selama toast masih tampil.
- Pengaturan terakhir per path diingat sebagai preset: saat folder itu ditambahkan lagi, port,
  mode, siaran LAN, dan batas IP-nya otomatis terisi. Preset bernama juga bisa disimpan dan
  dipakai lintas folder. Dialog **Kelola preset** menampilkan serta menghapus keduanya, dan
  bisa mengekspor atau mengimpor preset sebagai berkas JSON. Impor menggabungkan preset;
  path atau nama yang sama ditimpa versi impor.
- Kegagalan Mulai, Hentikan, atau Hapus tampil di kartu folder yang bersangkutan, bukan sebagai
  satu alert global. Error hilang sendiri setelah 10 detik dan punya tombol **Coba lagi**.
- Sakelar **Menu klik kanan Explorer** di panel Bagikan, default aktif.
- Tooltip dan menu tray menampilkan jumlah folder yang sedang berjalan, plus aksi
  **Mulai semua folder**, **Hentikan semua folder**, dan **Kelola preset**. Aksi batch
  mengirim notifikasi saat selesai.
- Daftar folder disimpan, jadi tetap ada setelah aplikasi ditutup. Token dan kode pairing
  tetap dibuat baru setiap sesi.
- Kode pairing 6 digit per sesi. PC tujuan harus mengetik kode itu sebelum token dikirim.
- Sakelar siaran LAN: matikan bila share tidak boleh muncul di daftar PC lain.
- Batas alamat IP opsional, plus pembatasan percobaan kode dan token per alamat.
- Lihat tiap sesi aktif: alamat, token, jumlah permintaan, dan lama berjalan.
- Pasang beberapa share sebagai beberapa huruf drive, buka di Explorer, lalu lepas kembali.
  Pemilih huruf otomatis melewati huruf yang sudah terpasang.
- Menu klik kanan Explorer: folder untuk menambah share, drive r-drive untuk membuka atau
  melepas pemetaan. Dipasang di HKCU saat aplikasi dijalankan, tanpa izin admin.
- Nyalakan layanan WebClient lewat UAC kalau belum menyala.
- Tema terang dan gelap. Tema gelap ada di [screenshot ini](docs/desktop-dark.png).
- Title bar kustom: geser jendela dari bar atas, plus tombol perkecil, perbesar, dan tutup.
  Jendela terbuka maksimal sejak awal.
- Dock aktivitas mencatat permintaan WebDAV, pemasangan drive, dan kegagalan.

## Prasyarat

Di kedua PC:

1. Windows 10 atau 11.
2. Layanan WebClient (WebDAV redirector) menyala. Sekali saja, butuh izin admin.
   `Start-Service WebClient`, atau pakai tombol "Aktifkan layanan" di aplikasi.
3. Port yang dipakai tiap share (mulai default 8020) diizinkan di Windows Firewall untuk
   jaringan privat.

Untuk membangun dari source:

- Rust stable dengan toolchain MSVC dan Visual Studio Build Tools (C++ workload).
- Bun 1.1 atau lebih baru.
- WebView2 Runtime (sudah ada di Windows 11).

## Menjalankan

```bash
bun install
bun run tauri dev      # jendela aplikasi + hot reload UI
bun run tauri build    # installer NSIS di src-tauri/target/release/bundle/nsis/
```

Hanya UI di browser (mode demo, tanpa backend):

```bash
bun run dev            # http://localhost:5173
```

Mode demo menandai setiap aksi dengan label demo di antarmuka dan tidak menyentuh sistem.

## Memakai

PC A, panel **Bagikan folder**:

1. Tekan **Tambah folder**. Pilih foldernya, atur port, lalu tentukan hanya baca atau baca tulis.
2. Tekan **Tambahkan**. Folder masuk daftar dengan status **berhenti**.
3. Tekan **Mulai** di kartu folder. Aplikasi menampilkan alamat `\\IP@port\token`, token sesi,
   dan kode pairing.
4. Ulangi untuk folder kedua. Port otomatis naik ke nomor berikutnya, dan folder baru punya
   token serta kode pairing sendiri.
5. **Hentikan** memutus sesi tetapi kartu folder tetap di daftar. **Ubah** membuka pengaturan
   path, port, dan mode folder; folder yang sedang berjalan dihentikan dulu. **Hapus**
   menghentikan sesi lalu menghapus folder dari daftar. File di disk tidak diubah.
6. Daftar folder tersimpan di PC ini. Setelah aplikasi dibuka lagi, folder tetap ada dalam
   status berhenti dan bisa dimulai ulang. Folder yang sudah dipindahkan ditandai
   **folder tidak ditemukan**.
7. Izinkan port yang dipakai di firewall kalau Windows bertanya.

Sakelar **Menu klik kanan Explorer** ada di panel Bagikan. Saat dimatikan, tiga verb folder
dan drive r-drive dihapus dari HKCU; saat dinyalakan lagi, verb dipasang ulang. Tray
menampilkan jumlah folder berjalan di tooltip dan menu, plus aksi mulai atau hentikan semua
folder. Notifikasi folder hilang memakai notifikasi Windows dan paling andal pada build
terpasang karena butuh shortcut Start Menu.

PC B, panel **Pasang sebagai drive**:

1. Pilih share dari daftar yang terdeteksi, lalu ketik **kode pairing** yang tampil di PC A.
   Tombol **Hubungkan** menukar kode itu dengan token sesi.
2. Kalau share tidak disiarkan, tempel alamat lengkap dari PC A atau isi host dan port manual,
   lalu ketik kode pairing yang sama.
3. Pilih huruf drive (default `G:`), tekan **Pasang drive**.
4. Ulangi untuk share lain. Huruf drive berikutnya dipilih otomatis, jadi beberapa folder
   bisa terpasang sekaligus. Tombol **Buka** dan **Lepas** ada di daftar drive terpasang.

Token adalah segmen path pertama, jadi token salah berarti 404. Token dibuat ulang
setiap sesi, dan kode pairing juga berganti setiap sesi baru.

Klik kanan di Explorer:

- Folder: **Tambah ke r-drive** membuka aplikasi dan menambah folder ke daftar dengan status
  berhenti. Sesi baru berjalan setelah Anda menekan **Mulai** di kartunya.
- Drive r-drive yang terpasang: **Buka drive r-drive** dan **Lepas drive r-drive**.

Menu klik kanan juga bisa dipakai lewat baris perintah:

```powershell
r-drive.exe --share "D:\arsip"
r-drive.exe --open-drive G:
r-drive.exe --unmount-drive G:
```

## Batasan yang perlu diketahui

- Tauri hanya mendukung toolchain **MSVC**. Percobaan build dengan GNU dan MinGW berhenti
  di tahap link karena batas ordinal export pada cdylib, jadi .exe resmi butuh Visual
  Studio Build Tools.
- Protokolnya WebDAV di atas HTTP tanpa TLS. Token dan isi file lewat jaringan sebagai
  teks biasa. Aplikasi ini untuk LAN tepercaya, jangan dibuka ke internet. Peringatan
  yang sama tampil di panel Bagikan saat sesi berjalan.
- Percobaan kode pairing dan token dibatasi 10 kegagalan per menit per alamat IP.
  Sesudah itu server menjawab 429 sampai jendela satu menit lewat.
- Kedua PC harus memakai versi r-drive yang sama. Beacon versi lama yang masih membawa
  token diabaikan.
- Setiap folder memakai port sendiri. Beberapa port berarti beberapa aturan firewall; izinkan
  rentang port yang Anda pakai, bukan hanya 8020.
- Windows menolak kredensial berbeda ke server yang sama pada satu sesi (error 1219). Karena
  setiap folder memakai port sendiri, `\\host@8020\tokenA` dan `\\host@8021\tokenB` dianggap
  server berbeda dan bisa terpasang bersama. Dua token berbeda pada port yang sama tetap
  ditolak.
- Verb **Drive** dari menu klik kanan terpasang untuk semua huruf drive. Aplikasi memeriksa
  dulu apakah huruf itu benar-benar pemetaan r-drive sebelum membuka atau melepasnya.
- Mode hanya baca menolak PUT, DELETE, MKCOL, MOVE, COPY, PROPPATCH di server.
- Penemuan share memakai UDP broadcast ke port 47823; jaringan yang memblokir broadcast
  tetap bisa memakai isian manual.
- Pemasangan drive butuh layanan WebClient yang menyala. Aplikasi bisa meminta Windows
  menyalakannya lewat UAC.
- Menu klik kanan baru aktif setelah aplikasi dijalankan sekali. Uninstaller menghapus
  entri HKCU yang dipasang aplikasi, termasuk preferensi sakelar menunya. Di Windows 11,
  menu ini ada di daftar **Show more options** karena memakai verb registry lama.
- Klik body atau tombol **Buka** pada notifikasi folder hilang hanya dilaporkan Windows selama
  toast masih tampil. Setelah toast pindah ke Action Center, klik tidak memicu sorotan kartu.
- Interval pemeriksaan folder dibatasi 5 sampai 3600 detik. Nilai di luar rentang itu ditolak.

## Verifikasi

```bash
bun run build            # tsc + vite build
bun run check:ui         # aturan teks dan warna
bun run verify:ui        # Playwright: 53 cek klik-through, screenshot di verification/
bun run verify:contrast  # kontras WCAG AA dua tema + target sentuh 44px
```

Rust:

```bash
cd src-tauri
cargo check              # type-check seluruh backend
```

Kode backend diuji tanpa Tauri lewat dua crate kecil, jadi yang diuji adalah source yang sama
persis dengan yang dipakai aplikasi:

- `src-tauri/davtest/` menjalankan `dav.rs` sebagai server WebDAV.
- `src-tauri/mounttest/` menjalankan `mount.rs` untuk memasang, mendaftar, dan melepas drive.

Contoh menjalankan uji rantai drive sungguhan (WebClient harus menyala):

```powershell
# server WebDAV uji
src-tauri\davtest\target\debug\davtest.exe $env:TEMP\uji 8099 tokentest123

# kode pemetaan milik aplikasi, di terminal lain
src-tauri\mounttest\target\debug\mounttest.exe G 127.0.0.1 8099 tokentest123
```

Hasil yang diharapkan: `mount ok=true`, `list jumlah=1`, `drive bisa dibaca=true`,
`unmount ok=true`, `list sesudah lepas jumlah=0`, lalu `HASIL=PASS`.

Uji tambahan lewat skrip Windows: `scripts/test-mount.ps1` (7 asersi: pasang, buka, baca isi,
isi berkas, tulis, hapus, lepas) dan `scripts/test-webdav.ps1` (23 asersi protokol + keamanan).

## Struktur proyek

| Bagian | Lokasi |
|---|---|
| UI React + Vite | `src/`, `src/components/`, `src/styles/` |
| Perintah Tauri | `src-tauri/src/lib.rs` |
| Server WebDAV | `src-tauri/src/dav.rs` |
| Pairing kode 6 digit | `src-tauri/src/pair.rs` |
| Pemasangan drive | `src-tauri/src/mount.rs` |
| Sesi bagikan | `src-tauri/src/share.rs` |
| Menu klik kanan | `src-tauri/src/shell.rs` |
| Penemuan LAN (UDP) | `src-tauri/src/discovery.rs` |
| Uji server tanpa Tauri | `src-tauri/davtest/` |
| Skrip verifikasi | `scripts/` |
| Arah desain | `DESIGN.md` |
| Aturan agen | `AGENTS.md` |

## Kalau bermasalah

| Gejala | Sebab dan tindakan |
|---|---|
| "WebDAV belum aktif" | Layanan WebClient berhenti. Tekan **Aktifkan layanan**, setujui UAC. |
| Pasang gagal, kode `WEBCLIENT_STOPPED` | Sama seperti di atas. |
| Pasang gagal, "PC sumber tidak menjawab" | Port tertutup firewall, atau alamat salah. Cek di PC sumber alamat yang ditampilkan. |
| Pasang gagal, kode 1219 | Sudah ada koneksi ke host itu dengan kredensial lain. `net use X: /delete` dulu. |
| Drive huruf tidak bisa dipakai | Huruf itu sudah dipakai drive lain. Pilih huruf lain. |
| Token salah | Token berganti tiap sesi. Salin ulang dari panel Bagikan. |

## Lisensi

Apache License 2.0. Teks lengkapnya ada di [LICENSE](LICENSE).
Copyright 2026 RudyCity.
