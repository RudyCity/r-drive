# r-drive: arah desain

Aplikasi Windows untuk memakai satu folder di PC lain sebagai drive. Bukan SaaS, bukan landing page:
satu layar kerja yang dipakai berulang, sering sambil menunggu transfer file.

## Design Read

Reading this as: aplikasi utilitas LAN desktop untuk satu pengguna teknis Windows,
dalam bahasa visual "graphite machine room" yang dipinjam dari doktrin r-ui,
dial ENERGY 2 / RHYTHM 2 / MOTION 1.

- **ENERGY 2**: tenang tapi tidak datar. Ada satu aksen tembaga yang tegas, sisanya netral.
- **RHYTHM 2**: komposisi dua panel asimetris (bagikan lebih lebar dari pasang),
  plus dock aktivitas di bawah. Tidak seragam, tidak acak.
- **MOTION 1**: hanya hover, fokus, dan transisi status. Tidak ada animasi masuk,
  tidak ada parallax. Alasan: aplikasi ini dipakai berulang, gerakan berlebih
  memperlambat pembacaan status.

## Identitas

- **Motif**: "drive tab", satu blok huruf mono dua karakter (`G:`) dengan takik 1px,
  dipakai di lockup, di panel bagikan, dan di baris aktivitas.
- **Garis rute**: satu garis rambut 1px dengan penanda arah dari panel kiri ke kanan,
  menandakan data mengalir dari folder ke drive. Ini satu-satunya gesture dekoratif;
  ia menjelaskan arah data, bukan hiasan.
- **Nama**: `r-drive`, ditulis huruf kecil semua, dengan titik pemisah tembaga
  antara `r` dan `drive` pada lockup.

## Palet

Dua warna inti netral (graphite hangat, paper hangat) plus satu aksen tembaga.
Warna semantik (sukses, gagal, peringatan) hanya dipakai sebagai titik status dan tag,
bukan sebagai warna dekoratif.

| Peran | Gelap | Terang |
|---|---|---|
| Canvas | `#0E0D0C` | `#F7F3EB` |
| Surface | `#161512` | `#FFFCF7` |
| Surface elevated | `#1E1C18` | `#EFE8DB` |
| Text primary | `#F5EFE6` | `#201A14` |
| Text secondary | `#B7AB99` | `#574A3B` |
| Aksen isi | `#C0714A` | `#9C4A25` |
| Aksen teks | `#E0A277` | `#8A3F1F` |

Alasan aksen tembaga: warna mesin, kabel, dan tembaga kabel LAN. Bukan biru-ungu
atau cyan yang jadi default alat AI, dan tetap terbaca sebagai "perangkat keras",
bukan "produk SaaS". Kontras teks di atas aksen isi memakai `#171310` / `#FFF9F2`
supaya lolos WCAG AA.

## Tipografi

- Teks UI: `Segoe UI Variable Text`, fallback `Segoe UI`. Alasan: font bawaan Windows,
  tidak butuh unduhan, dan ini aplikasi drive Windows. Nol dependensi webfont berarti
  aplikasi tetap benar saat PC target offline atau di LAN tertutup.
- Data dan label drive: `Cascadia Mono`, fallback `Consolas`. Alasan: huruf `0/O` dan `1/l`
  harus jelas saat membaca path, port, dan token. Bukan pilihan mono untuk gaya terminal.
- Skala: hero tidak dipakai. Judul panel 15px, body 14px, metadata 12px, micro 11px.
  Nama `r-drive` satu-satunya teks besar (22px) supaya ada satu titik fokus per layar.

## Bentuk dan elevasi

- Radius: 10px kartu, 8px kontrol, 999px hanya untuk titik status. Tidak semua elemen pill.
- Elevasi: bayangan hanya pada header lengket dan dialog konfirmasi. Panel memakai border 1px.
- Border: 1px seragam, tanpa garis kiri tebal berwarna.

## Yang sengaja tidak dipakai

- Gradien, glow, glassmorphism, grid latar, ikon Lucide, badge kapsul "Beta".
- Statistik karangan, testimoni, logo partner. Aplikasi ini tidak punya ketiganya.
- Tombol dengan panah dekoratif. Satu penanda arah hanya di garis rute.

## Dial per komponen

- Panel: ENERGY 2 lewat aksen pada satu aksi utama per panel.
- Dock aktivitas: RHYTHM 2 lewat baris tag mono yang berbeda dari panel form.
- Dialog: MOTION 1, hanya fade opacity 120ms, tanpa scale.
