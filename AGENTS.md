<!-- antislop:start -->
## antislop
Untuk pekerjaan UI, copy, aksesibilitas, layout mobile, atau komentar kode, baca `antislop.md` (core) lalu skill sesuai tugas:
- UI / visual: `skills/antislop-ui/SKILL.md`
- Copy & text: `skills/antislop-copywriting/SKILL.md`
- People: `skills/antislop-human/SKILL.md`
- Mobile / responsive: `skills/antislop-layoutmobile/SKILL.md`
- Code comments: `skills/antislop-code/SKILL.md`
Sebelum mulai, tanyakan ke pengguna kapan antislop dipakai: selama pengerjaan, atau setelah selesai.
<!-- antislop:end -->

# r-drive

Proyek Tauri v2 + React + Vite + Bun. Backend Rust menyajikan folder lewat WebDAV
dan memasang drive Windows lewat `net use`.

## Aturan kerja proyek ini

- Arah desain ada di `DESIGN.md`; antislop dipakai mode DURING untuk proyek ini.
- Semua teks UI berbahasa Indonesia, tanpa em dash.
- Setiap kontrol harus punya aksi nyata. Tidak ada tombol hiasan.
- Komponen baru memakai token di `src/styles/tokens.css`, bukan nilai warna langsung.
- Backend: perintah Tauri di `src-tauri/src/`, WebDAV di `src-tauri/src/dav.rs`.
- Verifikasi: `bun run build` untuk frontend, `cargo check` untuk Rust,
  `bun run check:ui` untuk aturan teks dan gaya.
