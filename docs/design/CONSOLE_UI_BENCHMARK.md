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


## Audit referensi mendalam (26 Desember 2026)

## Pembaruan benchmark — EA SPORTS FC 27 (terbaru per 26 Desember 2026)

**FC 27 telah rilis pada 25 September 2026** ([pengumuman resmi EA](https://www.ea.com/games/ea-sports-fc/news/fc-27-launches-today)).
Jangan memperlakukan FC 26 sebagai versi terbaru. FC 26 tetap referensi evolusi FC IQ, sedangkan **FC 27 v1.1** adalah benchmark UI PS5 yang lebih mutakhir.

Sumber primer: [EA SPORTS FC 27 Title Update v1.1 Pitch Notes](https://www.ea.com/games/ea-sports-fc/fc-27/news/update-v1-1-pitch-notes) (Oktober 2026), [FC 27 Gameplay Deep Dive](https://www.ea.com/games/ea-sports-fc/fc-27/news/pitch-notes-fc27-gameplay-deep-dive) (29 Juli 2026).
EA menyatakan Team Management UI dirombak untuk **navigasi yang lebih bersih dan keterbacaan lebih tinggi**. Dokumentasi visual versi ini menampilkan diagram posisi, detail pemain terpilih, statistik yang dikelompokkan, navigasi tab dan bantuan tombol.

**Yang diekstrak untuk Hyperfootball:**
1. Hierarki jelas antara pitch, konteks pemain yang sedang dipilih, tab, dan tindakan yang bisa dilakukan; judul pemain, posisi dan atribut dapat dipindai tanpa membuka dropdown.
2. Pemilihan pemain menampilkan detail yang relevan, tetapi **jangan mengubah bangku cadangan di kanan menjadi daftar pemain inti**. Detail lengkap dapat ditampilkan pada menu Pemain atau overlay khusus di kemudian hari, sesuai kontrak dua tim.
3. Penanda form/kebugaran/OVR dinamis hanya boleh diimplementasikan jika data sumber dan mesin dukung. Jangan menampilkan angka FC 27 atau status cedera pemain tanpa data nyata.
4. FC 27 menggeser sebagian gameplay bertahan menuju **aksi tackle yang lebih manual** dan meningkatkan lari penyerang ke ruang. Keduanya adalah ide studi gameplay, bukan fitur yang sudah selesai di Hyperfootball.
5. Referensi visual resmi dipakai untuk membandingkan keterbacaan/fokus/ritme; teks logo, model, foto pemain, suara, musik dan bahan proprietary tidak disalin.

### EA SPORTS FC 26 (PS5) — pola yang relevan

Sumber primer: [EA FC 26 Gameplay Deep Dive, 22 Juli 2025](https://www.ea.com/games/ea-sports-fc/fc-26/news/pitch-notes-fc26-gameplay-deep-dive).
Untuk evaluasi komposisi, lihat *Team Management* di [OnPSX](https://www.onpsx.de/news/ea-sports-fc-26-ultimate-team-deep-dive/) dan [Operation Sports](https://www.operationsports.com/ea-fc-26-how-to-customize-tactics-and-player-instructions/).

- **Navigasi hierarkis:** header merek/Team Management, tab Squad/Tactics/Assignments, fokus jelas, footer bantuan input yang sesuai perangkat.
- **Diagram formasi:** titik pemain dan posisi relatif, wajah atau placeholder, label nama dan OVR, indikator posisi non-alami. Nilai pemain bersumber dari data EA dan **tidak** boleh dipindahkan ke Hyperfootball sebagai nilai resmi.
- **Bangku cadangan:** rangkuman pemain cadangan mudah dipindai dan dipilih. FC 26 menaruh sebagian roster di bawah diagram pada screenshot; **Hyperfootball menaruh hanya cadangan di kanan tiap pitch dan dua tim bersama**, mengikuti mandat pengguna, bukan menyalin layout 1:1.
- **With / Without Ball:** perbedaan fase kepemilikan bola menjadi konteks pembacaan formasi dan instruksi. Pada Hyperfootball, fase ditampilkan melalui instruksi per posisi yang memang diproses `applyPlayerInstruction`, tanpa berpura-pura mensimulasikan koordinat masa depan setiap pemain.
- **Tactical Breakdown:** FC 26 memperlihatkan enam sumbu Attack, Defence, Build-Up, Width, Length, Endurance. Hyperfootball boleh memakai ringkasan serupa kelak hanya ketika setiap nilai dihitung dari state, bukan dibuat untuk dekorasi.
- **Kualitas respons:** FC 26 menyatakan dua preset gameplay (Competitive dan Authentic) untuk konteks permainan berbeda. Ini benchmark rasa respons, bukan fitur yang langsung dicentang selesai dalam mesin 5v5.

### eFootball 2026 v6.0.0 (PS5/PC) — pola yang relevan

Sumber primer: [Konami Season Update 8 Desember 2026](https://www.konami.com/efootball/en-us/topic/news/5643) dan [eFootball Official Overview](https://www.konami.com/efootball/en-us/page/overview).

- **Game Plan → Tactics:** penempatan pemain serta instruksi dan pengaturan peran dilakukan lewat diagram, bukan melalui daftar dropdown sebagai editor primer.
- **Fluid Formation:** pembaruan 2026 menyediakan formasi menyerang dan bertahan; implementasi penuh membutuhkan state dan pergeseran pemain yang sungguh diproses engine, bukan dua diagram tanpa efek.
- **Playstyle Overload:** tambahan pada 2026 membuat daftar gaya permainan menjadi lebih luas daripada daftar 2025. Jangan menyalin label/gameplay tanpa menghubungkan AI tim dan memverifikasi perilakunya.
- **Gaya pemain menyerang vs bertahan:** metadata per pemain dapat berbeda. Hyperfootball baru mendukung instruksi posisi tertentu, belum semua taktik individu/eFootball.
- **Data dan status pemain:** preferensi posisi/sumber/penilaian harus dipisahkan dari identitas klub. Aset dan kartu orisinal, tidak menggunakan foto/profil gameplay eFootball tanpa izin.

### Matriks penerimaan bertahap

| Pola | Status saat ini | Langkah teknis untuk diterima |
| --- | --- | --- |
| Dua tim dan bench-only kanan | Integrated | Tetap uji screenshot wide/mobile dan interaksi swap |
| Keyboard/mouse utama + controller opsional | Integrated | Tes native browser, fokus dan label sesuai perangkat |
| Formasi 5v5 playable | Integrated | Tiga preset memengaruhi kickoff/AI dan replay |
| Dengan/tanpa bola (pratinjau instruksi) | In progress | Dua fase membaca `selection[side + 'Instructions']` dan badge dari aturan mesin yang sudah tersedia, tidak memutasi lineup |
| Fluid Formation menyerang/bertahan aktual | Belum | Taktik per-fase disimpan dan digunakan mesin secara deterministik untuk 5v5, kemudian diuji |
| Player roles & perbandingan detail konsol | Parsial | Hanya tampilkan atribut bersumber dan instruksi yang sungguh berfungsi |
| Formasi 11v11, offside, kartu | Belum | Mesin, AI, aturan, visual, replay dan performa lulus sebelum diaktifkan |
| Foto wajah, logo klub asli, rating FC/PES | Tidak tersedia sebagai aset berizin | Jalur lisensi sah atau gunakan aset orisinal |

**Larangan klaim:** jangan menyebut Hyperfootball sudah 11v11, memiliki FC IQ/eFootball lengkap, setara grafis PS5, atau sudah memakai real-life faces dan official OVR tanpa bukti. Tirukan mutu, mekanik, alur, dan keterbacaan dengan implementasi orisinal. Kode, model, tekstur, audio, antarmuka, dan lambang pihak lain **tidak boleh disalin mentah-mentah**.
