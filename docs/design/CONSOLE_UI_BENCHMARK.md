# Hyperfootball — Standar pengalaman Team Management bergaya konsol PS5

**Tanggal:** 26 Desember 2026  
**Status:** acuan implementasi, bukan klaim bahwa UI sudah identik atau setara dengan EA SPORTS FC.  
**Repository:** `gunawan043/hyperfootball`, branch rilis `main`.

## Referensi yang diteliti

- EA SPORTS FC 26, *Pitch Notes: Gameplay Deep Dive*: https://www.ea.com/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-gameplay-deep-dive. Referensi untuk penanda pemain di luar posisi, tampilan "with/without ball", navigasi ke taktik aktif, assignment dan ringkasan taktik.
- Tangkapan layar konsol FC 26 Team Management yang diterbitkan media (struktur: header/tab horizontal, pitch dengan pemain, OVR, pemain pengganti, bantuan tombol di footer). Gunakan sebagai **benchmark struktur/interaksi**, bukan sumber aset yang boleh disalin.

Jangan menyalin logo EA, gambar wajah berlisensi, font proprietary, ikon PS5, grafik UI, atau rating resmi. Identitas visual dan aset Hyperfootball harus orisinal. Persamaan yang dituju adalah mutu, keterbacaan, respons dan alur, bukan reproduksi aset berpemilik.


**Keputusan produk terbaru (26 Desember 2026):** Aturan terdahulu yang mewajibkan *dua tim selalu* terlihat telah diganti oleh **satu editor untuk Single Player** dan **dua editor berdampingan untuk Local Multiplayer dua pemain manusia**. Kode `main` saat keputusan ini dicatat masih memakai editor dua tim tanpa mode multiplayer lokal. **Jangan menganggap pergantian panel sebagai multiplayer yang sudah berfungsi.**

## Kontrak UX pengguna — jangan diubah

1. **Single Player / satu pemain manusia:** Team Management hanya perlu **satu editor tim**, untuk tim yang dikendalikan pemain. Lawan AI tetap dipersiapkan untuk pertandingan, tetapi **tidak** harus memiliki panel pengaturan kedua pada layar ini. Pemilihan lawan dapat berada pada alur prapertandingan terpisah.
2. **Local Multiplayer / dua pemain manusia:** Team Management menampilkan **dua editor tim sekaligus dalam satu layar**, masing-masing untuk Pemain 1 dan Pemain 2. Kedua pemain mengatur tim mereka secara independen. Mode multiplayer lokal adalah **target pengembangan**, belum boleh dilaporkan sebagai fitur playable.
3. **Pada setiap editor tim:** diagram formasi di kiri, **hanya pemain cadangan** di kanan. Kelima pemain inti **hanya tampil sebagai marker di lapangan**, tidak digandakan pada panel kanan.
4. Pemain cadangan dipilih dari panel kanan. Tukar posisi antarpemain inti lewat dua marker di lapangan; validasi penjaga gawang tidak berubah. Pada layar sempit, pertahankan hubungan lapangan-kiri / cadangan-kanan dengan navigasi scroll yang jelas.
5. **Keyboard + mouse adalah kontrol utama PC.** `1–7` untuk menu, panah untuk fokus pemain, `Enter/Space` memilih, `Esc` kembali. `Q/E` untuk pindah tim berlaku saat ada dua panel. Controller adalah opsi tambahan; petunjuk L1/R1, silang/lingkaran dan D-pad hanya muncul jika gamepad tersambung.
6. Pilihan mode harus **eksplisit**, bukan menebak multiplayer dari jumlah controller yang terhubung. Pisahkan jumlah **pemain manusia** (1 atau 2) dari lima atlet per tim yang sudah ada di engine 5v5.
7. Susunan tetap 5v5 sampai mesin pertandingan mendukung jumlah atlet berbeda; jangan menyajikan 11v11 sebagai playable.
8. OVR, potret dan liga tidak boleh dipalsukan. Gunakan `—` untuk nilai yang tak tersedia, avatar orisinal untuk wajah tanpa izin, dan metadata klub hanya berdasarkan sumber yang disediakan.

## Rujukan hierarki visual untuk tahap berikutnya

- **Header konsol:** identitas Hyperfootball, judul besar, konteks pertandingan, tab horizontal dengan fokus aktif sangat jelas; hindari menu dropdown sebagai editor utama.
- **Pitch:** tanda lapangan yang tetap terbaca dalam resolusi 1920×1080 dan 1366×768. Nama, posisi, nomor dan OVR pemain di titik formasi. Penanda posisi non-alami dan fokus keyboard/hover dengan kontras tinggi.
- **Bangku cadangan di kanan tiap pitch:** baris ringkas, nomor, avatar orisinal, nama, posisi, OVR atau tanda belum dinilai, status dapat dipilih/tidak.
- **Taktik/peran:** perubahan hanya dianggap selesai bila terhubung ke mesin pertandingan dan snapshot replay; jangan menambah pengaturan dekoratif yang belum bekerja.
- **Footer:** petunjuk tombol sesuai perangkat yang benar-benar digunakan, tombol kembali/terapkan selalu jelas.
- **Aksesibilitas:** label ARIA, fokus keyboard, sentuhan, layar mobile, dan `prefers-reduced-motion`.
- **Transisi:** pendek, halus, tidak memblokir input; jangan mengorbankan waktu respons untuk efek grafis.

## Implementasi yang sudah digabung

- **B0.4b / PR #14 (baseline lama):** dua editor tim berdampingan, inti hanya di pitch, cadangan saja di kanan, instruksi slot dan eksekutor bola mati. Implementasi ini belum memilih jumlah panel berdasarkan mode manusia.
- **PR #16 / `f03a562d`:** interaksi controller tambahan, kontrol keyboard utama, tampilan widescreen, navigasi panah lapangan/cadangan, dan penghentian sementara draw Three.js saat editor terbuka. CI PR-head: **279/279 tes serta build lulus**, browser/WebGL interaksi lulus.
- **PR #17 / `0dcb4c69`:** canvas tidak dikomposit saat editor terbuka dan blur mahal dihilangkan; frame input tidak dihitung sebagai FPS render. CI/browser PR-head lulus. Pada headless software WebGL screenshot yang mengalami timeout turun dari **9 menjadi 3**, tetapi evaluasi visual dari seluruh screenshot **belum lengkap**. Angka tersebut bukan benchmark FPS perangkat pengguna.

## Gerbang QA sebelum menyatakan kualitas setara konsol

1. Screenshot nyata **Single Player** dengan satu pitch dan satu panel bench, serta screenshot **Local Multiplayer** dengan dua pitch dan dua panel bench pada desktop **1920×1080 dan 1366×768** dan layar sempit **390×844**. Dua panel pada mode multiplayer hanya dapat diterima setelah mode dua pemain benar-benar diimplementasikan.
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
