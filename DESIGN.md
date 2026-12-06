# r-drive: arah desain

Aplikasi Windows untuk memakai satu folder di PC lain sebagai drive. Bukan SaaS, bukan landing page:
satu layar kerja yang dipakai berulang, sering sambil menunggu transfer file.

## Design Read

Reading this as: aplikasi utilitas LAN desktop untuk satu pengguna teknis Windows,
dalam bahasa visual "graphite machine room" yang mengikuti doktrin r-ui v3.6.

- **DENSITY 7**: rapat tapi tidak sesak. Padding panel 16px, jarak antar field 12-16px,
  tinggi kontrol 34px. Satu layar memuat form share, daftar peer, dan dock aktivitas.
- **RADIUS 8px**: sudut tegas untuk kontrol (8px), dock dan dialog 10px, tag 6px,
  titik status penuh. Bukan 0px brutalist dan bukan 16px ke atas yang terasa konsumer.
- **MOTION 2**: hanya hover, fokus, tekan, dan fade status 180-280ms dengan kurva spring
  pendek. Tidak ada animasi masuk, parallax, atau loop dekoratif.
- **CONTRAST**: WCAG 2.2 AA di kedua tema, target sentuh 44px di layar sempit, fokus dua
  cincin. Status tidak pernah hanya bergantung pada warna.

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
| Surface | `#141311` | `#FFFDF9` |
| Surface elevated | `#1B1916` | `#F1EADF` |
| Text primary | `#F5EFE6` | `#201A14` |
| Text secondary | `#B9AD9C` | `#574A3B` |
| Aksen isi | `#C0714A` | `#9C4A25` |
| Aksen teks | `#E2A678` | `#8A3F1F` |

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
- Skala: hero tidak dipakai. Judul panel 14px, body 14px, UI 13px, metadata 11px,
  micro-caps 10px. Nama `r-drive` satu-satunya teks besar (20px), dan nilai statistik
  memakai 18px mono tabular supaya status terbaca dari jauh.
- Bobot: hanya tiga bobot (400 regular, 600 medium, 700 bold). Nama `r-drive` memakai
  700, judul dan label memakai 600. Tidak ada bobot 500 atau 650 di antaranya.

## Bentuk dan elevasi

- Radius: 10px dock dan dialog, 8px kontrol, 6px tag, 999px hanya untuk titik status.
- Permukaan: kanvas dan panel memakai satu bidang (unified canvas). Panel tidak lagi
  berupa kartu berbingkai; pemisah memakai garis rambut 1px. Dock aktivitas melayang
  sebagai pulau kapsul dengan border 1px dan bayangan tipis.
- Elevasi: hanya dialog, menu select, dan dock melayang. Permukaan lain memakai
  micro-sheen 1px di tepi atas, tanpa bayangan tebal atau blur pekat.
- Border: 1px seragam, tanpa garis kiri tebal berwarna.

## Title bar

- Jendela memakai title bar kustom tanpa dekorasi OS (r-ui 18.2). Satu baris 48px
  memuat merek, konteks PC, status, tema, dan kontrol jendela. Jendela terbuka
  maksimal sejak awal, dan tombol perbesar berubah menjadi kembalikan.
- Area non-interaktif bisa digeser; klik ganda memaksimalkan atau mengembalikan.
- Kontrol jendela memakai ikon 12px stroke 1.75, target 34x30px, dan hover tutup
  memakai wash danger, bukan merah menyala.
- Di mode demo browser, kontrol tampil nonaktif dengan keterangan hanya desktop.

## Yang sengaja tidak dipakai

- Gradien, glow, glassmorphism, grid latar, ikon Lucide, badge kapsul "Beta".
- Statistik karangan, testimoni, logo partner. Aplikasi ini tidak punya ketiganya.
- Tombol dengan panah dekoratif. Satu penanda arah hanya di garis rute.

## Dial per komponen

- Panel: DENSITY 7 lewat satu aksi utama per panel, tanpa kotak berbingkai.
- Dock aktivitas: pulau melayang dengan irama baris mono yang berbeda dari panel form.
- Title bar: satu baris 48px, area geser di luar kontrol, tiga tombol jendela 30px.
- Dialog: MOTION 2, hanya fade opacity 180ms, tanpa scale.
