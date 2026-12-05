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

## Instruction Fidelity (default)

Skill `instruction-fidelity` dipakai sebagai default untuk semua task di proyek ini:
`~/.dsh/skills/instruction-fidelity/SKILL.md`. Muat di awal task; ringkasan kontraknya:

1. Konfirmasi maksud: sebut maksud, scope, dan rencana langkah, lalu tunggu "Lanjut"
   sebelum menulis file atau menjalankan perubahan.
2. Zero scope creep: ubah hanya yang diminta; tanpa refactor, reformat, atau tambah
   dependency di luar permintaan.
3. Zero silent omission: tanpa TODO, stub, placeholder, atau requirement yang dilewati.
4. Negative constraint absolut: larangan eksplisit menang atas kemudahan.
5. Evidence-gated: klaim selesai hanya dengan bukti terminal (exit code 0, output test,
   atau diff yang diperiksa).
6. Delegasi lossless: kirim constraint utuh ke subagent dan audit hasil mentahnya.

Verifikasi wajib sebelum lapor selesai: `bun run build`, `cargo check`, `bun run check:ui`.
Laporan akhir: status DONE/PARTIAL/BLOCKED, tabel bukti, file yang berubah, lalu
rekomendasi Must-have, Good-to-have, Nice-to-have.
