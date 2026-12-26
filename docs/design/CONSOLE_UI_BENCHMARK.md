# Hyperfootball — Standar pengalaman Team Management bergaya konsol PS5

**Tanggal:** 26 Desember 2026  
**Status:** acuan implementasi, bukan klaim bahwa UI sudah identik atau setara dengan EA SPORTS FC.  
**Repository:** `gunawan043/hyperfootball`, branch rilis `main`.

## Referensi yang diteliti

- EA SPORTS FC 26, *Pitch Notes: Gameplay Deep Dive*: https://www.ea.com/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-gameplay-deep-dive. Referensi untuk penanda pemain di luar posisi, tampilan "with/without ball", navigasi ke taktik aktif, assignment dan ringkasan taktik.
- Tangkapan layar konsol FC 26 Team Management yang diterbitkan media (struktur: header/tab horizontal, pitch dengan pemain, OVR, pemain pengganti, bantuan tombol di footer). Gunakan sebagai **benchmark struktur/interaksi**, bukan sumber aset yang boleh disalin.

Jangan menyalin logo EA, gambar wajah berlisensi, font proprietary, ikon PS5, grafik UI, atau rating resmi. Identitas visual dan aset Hyperfootball harus orisinal. Persamaan yang dituju adalah mutu, keterbacaan, respons dan alur, bukan reproduksi aset berpemilik.

## Kontrak UX pengguna — jangan diubah

1. Layar Team Management **menampilkan kedua tim sekaligus**, bukan satu tim bergiliran.
2. Pada **setiap** tim: lapangan formasi di kiri, bangku cadangan **di kanan**. Kelima pemain inti **hanya ditampilkan pada marker di lapangan**; panel kanan tidak mengulang daftar pemain inti.
3. Pemain cadangan dipilih dari panel kanan. Tukar posisi antar-pemain inti hanya dengan memilih dua marker lapangan. Posisi penjaga gawang tetap tervalidasi.
4. Pada layar sempit, kedua tim dan bangku tetap tersedia melalui penggeseran serta pintasan `Lapangan / Daftar Pemain`, tanpa mengubah panel kanan menjadi daftar inti.
5. **Keyboard + mouse adalah kontrol utama PC.** `Q/E` untuk tim, `1–7` untuk menu, panah untuk fokus pemain, `Enter/Space` memilih, `Esc` kembali. Controller adalah opsional: petunjuk L1/R1, silang/lingkaran dan D-pad **hanya muncul jika gamepad tersambung**.
6. Susunan tetap 5v5 sampai mesin pertandingan benar-benar mendukung ukuran dan aturan berbeda. Jangan menampilkan formasi 11v11 seakan-akan sudah playable.
7. OVR, potret dan liga tidak boleh dipalsukan. Gunakan `—` untuk OVR tak tersedia; avatar orisinal untuk wajah tanpa izin; metadata klub hanya berdasarkan sumber yang disediakan.

## Rujukan hierarki visual untuk tahap berikutnya

- **Header konsol:** identitas Hyperfootball, judul besar, konteks pertandingan, tab horizontal dengan fokus aktif sangat jelas; hindari menu dropdown sebagai editor utama.
- **Pitch:** tanda lapangan yang tetap terbaca dalam resolusi 1920×1080 dan 1366×768. Nama, posisi, nomor dan OVR pemain di titik formasi. Penanda posisi non-alami dan fokus keyboard/hover dengan kontras tinggi.
- **Bangku cadangan di kanan tiap pitch:** baris ringkas, nomor, avatar orisinal, nama, posisi, OVR atau tanda belum dinilai, status dapat dipilih/tidak.
- **Taktik/peran:** perubahan hanya dianggap selesai bila terhubung ke mesin pertandingan dan snapshot replay; jangan menambah pengaturan dekoratif yang belum bekerja.
- **Footer:** petunjuk tombol sesuai perangkat yang benar-benar digunakan, tombol kembali/terapkan selalu jelas.
- **Aksesibilitas:** label ARIA, fokus keyboard, sentuhan, layar mobile, dan `prefers-reduced-motion`.
- **Transisi:** pendek, halus, tidak memblokir input; jangan mengorbankan waktu respons untuk efek grafis.

## Implementasi yang sudah digabung

- **B0.4b / PR #14:** dua tim berdampingan, inti hanya di pitch, cadangan saja di kanan, instruksi slot dan eksekutor bola mati.
- **PR #16 / `f03a562d`:** interaksi controller tambahan, kontrol keyboard utama, tampilan widescreen, navigasi panah lapangan/cadangan, dan penghentian sementara draw Three.js saat editor terbuka. CI PR-head: **279/279 tes serta build lulus**, browser/WebGL interaksi lulus.
- **PR #17 / `0dcb4c69`:** canvas tidak dikomposit saat editor terbuka dan blur mahal dihilangkan; frame input tidak dihitung sebagai FPS render. CI/browser PR-head lulus. Pada headless software WebGL screenshot yang mengalami timeout turun dari **9 menjadi 3**, tetapi evaluasi visual dari seluruh screenshot **belum lengkap**. Angka tersebut bukan benchmark FPS perangkat pengguna.

## Gerbang QA sebelum menyatakan kualitas setara konsol

1. Screenshot nyata desktop **1920×1080 dan 1366×768**, layar sempit **390×844**, kedua pitch serta kedua panel bench terlihat sesuai kontrak.
2. Uji keyboard, mouse, controller opsional dan navigasi mobile dengan assertions fungsional, termasuk pergantian, swap antar marker, fokus, pemilihan klub dan validasi.
3. Uji pertandingan/replay setelah perubahan formasi dan taktik; tangkap tes browser WebGL2 tanpa page errors.
4. Catat **FPS, frame time, draw calls, dan segitiga** pada perangkat GPU yang diketahui; bedakan pengukuran perangkat nyata dari SwiftShader/headless.
5. Pertahankan pilihan grafis Ringan/Sedang/Tinggi dan optimasi Three.js sebelum menilai migrasi ke engine atau layanan lain. **SaaS adalah model layanan, bukan pengganti renderer 3D di browser.**
6. Lakukan tinjauan visual terhadap referensi yang sah dengan kriteria numerik (tipografi, jarak, kontras, fokus, informasi, respons), bukan sekadar mengklaim 'persis'.
7. Status `merged`, `tests passed`, `browser verified`, `visual accepted` dan `deployed` harus dilaporkan **terpisah**.

## Urutan perbaikan selanjutnya

1. Kumpulkan screenshot referensi dan Hyperfootball dari viewport sama; perbaiki capture yang masih timeout.
2. Perbaiki kepadatan informasi, representasi pemain/orisinal, keterbacaan nama/OVR dan ritme perpindahan tab.
3. Tambahkan presentasi taktik yang membedakan saat menguasai dan tidak menguasai bola **hanya untuk keadaan yang didukung simulasi 5v5**.
4. Ukur performa 3D pada perangkat target, lalu putuskan optimasi LOD/material/rendering lebih lanjut berdasarkan data.
