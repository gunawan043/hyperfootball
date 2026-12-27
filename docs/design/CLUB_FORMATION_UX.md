# Spesifikasi UI — Pemilihan Klub & Formasi Hyperfootball

**Status:** keputusan desain Fase B (B0) — 26 Desember 2026.

## UI-05 — Implementasi panel cadangan di samping lapangan (27 Desember 2026)

Antarmuka Team Management ringkas `src/fc-squad-ui.js` sekarang memakai
kolom lapangan **dan** kolom bangku cadangan di **sebelah kanan**. Pemain
inti tetap HANYA muncul sebagai marker pada lapangan, sedangkan bangku
hanya berisi pemain yang tidak ada pada `homeLineup`/`awayLineup`.
Pemilihan cadangan, pertukaran marker lapangan, validasi GK dan OVR
yang tidak diketahui tetap memakai logika yang sama.

- Mode `single`: satu panel lapangan + bench, lawan CPU tetap dikonfigurasi
  dengan pemilih terpisah; tidak membuat panel pemain manusia kedua.
- Mode `local`: dua panel bersamaan; masing-masing memiliki lapangan
  dan bench sendiri serta tombol pemain yang independen.
- Pada layar sempit (hingga 560 px), bench tetap di sisi kanan dengan
  kolom lebih kecil dan scroll internal, bukan pindah di bawah lapangan.
- Taktik/penugasan pada tab lain tetap di panel kanan, tanpa menghilangkan
  opsi formasi. Tanpa perubahan pada kontrak simulasi 5v5 atau 11v11.
- Browser Smoke mengukur posisi x/y pitch dan bench di viewport 1366 × 768
  dan 560 × 900, serta memverifikasi 5 marker inti tiap tim dan tidak ada
  marker inti dalam bench.

## Keputusan produk terbaru — 1 vs 2 pemain manusia (menggantikan mandat B0.3/B0.4b sebelumnya)

**26 Desember 2026 — Perintah pengguna yang berlaku untuk pengembangan berikutnya:**

| Mode permainan | Team Management yang ditampilkan |
| --- | --- |
| **Single Player (1 manusia vs CPU)** | **Satu** panel pengaturan untuk tim yang dikendalikan pemain. Tim lawan tetap tersedia di match setup, tetapi editor kedua tidak wajib tampil. |
| **Local Multiplayer (2 manusia dalam satu layar)** | **Dua** panel pengaturan tim **bersamaan** di satu layar, satu untuk setiap pemain. Keduanya dapat mengubah formasi, susunan, taktik dan bangku masing-masing tanpa saling mengganggu. |

Pada **setiap** panel, pemain inti hanya ada sebagai marker pada diagram lapangan; panel di **kanan** lapangan berisi **pemain cadangan saja**, tidak menyalin daftar inti. Tukar posisi inti lewat dua marker lapangan. Tidak perlu memindahkan daftar pemain ke bawah lapangan.

Mode harus dipilih secara eksplisit; jangan menganggap dua panel tim pada versi sekarang berarti sudah ada dua pemain manusia yang bisa bermain. **Riwayat:** saat keputusan awal ini dicatat, mode-aware belum ada. Sejak PR #22/#23 dan PR #24, `main` kini menampilkan 1 editor pada Single Player dan 2 editor pada multiplayer lokal 2 manusia yang benar-benar dimainkan dengan satu keyboard.** Pertahankan kode dan pengujian yang berfungsi sambil menambah pemilihan mode, input terpisah dan test deterministik secara bertahap.

**Gate implementasi:** satu pemain → satu editor dan bench; dua pemain lokal → dua editor dan dua bench; data pemain tetap 5v5 per tim, lineup tidak terduplikasi, input pemain tidak saling mengubah tim, pilihan dapat disimpan/dipulihkan tanpa merusak replay. Keyboard/mouse tetap input utama PC; controller opsional.

Bagian B0.3/B0.3.2/B0.4b di bawah adalah **catatan historis implementasi** dan tidak lagi menjadi mandat bahwa kedua tim *harus* ditampilkan pada Single Player.

## Status implementasi mutakhir — 26 Desember 2026

- Single Player: satu formasi & satu bangku cadangan di kanan; tim CPU dipilih di panel tersendiri. Diintegrasikan PR #22.
- Multiplayer lokal: dua tim yang dikendalikan dua manusia benar-benar berada dalam satu pertandingan 5v5. Kedua editor tampil bersamaan ketika mode **2 PEMAIN** dipilih di menu awal. Diintegrasikan PR #24 (`893bfe31`).
- P1 menggunakan WASD/J/K/Q/F dan P2 menggunakan panah/U/I/O/P pada satu keyboard. Pengelolaan skuad tetap terpisah. Dua controller dalam pertandingan dan mode daring **belum didukung**.
- Pengujian PR #24: 293/293 unit test, build dan Chromium/WebGL browser smoke lulus. Kebutuhan QA lanjutan: keyboard ghosting fisik, HUD keterbacaan, latensi input, performa GPU nyata, dan layout perangkat kecil.
- Batas jumlah atlet tetap 5v5, bukan 11v11.

## Dasar referensi visual

Pengguna memberikan screenshot layar manajemen PSG pada sebuah game sepak bola mirip PES: sisi kiri memuat diagram lapangan dengan potret pemain dan posisi; sisi kanan memuat susunan inti dan cadangan dengan singkatan posisi serta nilai pemain. Tampak notasi formasi **4-2-2-2**, nama pemain, nomor dan beberapa nilai, serta tindakan `Lineup/Edit Position`. Screenshot adalah **rujukan struktur dan pengalaman**, bukan data skuad PSG terkini, rating resmi, aset wajah, atau lisensi penggunaan elemen antarmuka.

## Tujuan UX

1. **Pilih pertandingan:** pilih tim sendiri dan lawan melalui kategori liga/negara bila data tersedia; cari nama klub; tampilkan identitas, warna seragam, nama pendek, status demo/real, sumber dan kebaruan data.
2. **Taktik/Formasi:** diagram lapangan menjadi pusat layar; setiap slot menampilkan singkatan posisi, pemain, nomor punggung dan rating `OVR` atau `—`. Pemain cadangan pada panel yang dapat di-scroll di samping.
3. **Pergantian pemain:** klik/ketuk slot untuk memilih pengganti dari cadangan; memungkinkan tukar dua slot yang kompatibel, tampilkan posisi asli/alternatif, konfirmasi bila pemain dipasang di posisi tidak ideal (setelah mesin mendukung).
4. **Pengaturan tim:** pilihan formasi yang kompatibel dengan jumlah pemain, preset taktik kelak, reset ke susunan awal, simpan dan terapkan; tampilkan formasi saat lineup digunakan dalam match.
5. **Kualitas interaksi:** keyboard, pointer dan sentuhan; fokus dan aria-label jelas; modal bekerja pada layar sempit; perubahan pilihan tidak diam-diam mengganti pemain pilihan pengguna.

## Pembatasan jujur versi saat ini

Simulasi saat ini **5v5**: `LINEUP_SLOTS = [GK, CB, LM, RM, ST]`. Diagram awal harus sesuai lima pemain tersebut, bukan menggambar 11 pemain palsu; label formasi dapat ditulis **1–1–2–1 termasuk GK**, atau **1–2–1 tidak termasuk GK** sesuai konvensi yang dijelaskan dalam UI. **4-2-2-2** pengguna merupakan referensi tampilan 11v11 dan menjadi target fase perluasan E, bukan fitur yang dapat langsung dimainkan sekarang.

Data pemain API-Football menyuplai nama, identitas, nomor dan kelompok posisi, tetapi **tidak otomatis memberi OVR FIFA/PES**. Gunakan `— / belum dinilai` untuk data yang belum ada, dan label sumber untuk penilaian internal; jangan memalsukan atribut asli. Foto wajah/logo/jersey bermerek hanya ditampilkan bila sumber aset dan hak pemakaian diizinkan; gunakan avatar dan emblem orisinal sebagai fallback.

## Kesenjangan dengan UI saat ini

Saat ini `src/squad-ui.js` sudah memiliki pemilihan dua klub, lima dropdown slot GK/CB/LM/RM/ST, pergantian pemain kompatibel, panel cadangan, angka OVR bila tersedia, laporan kesegaran feed, dan validasi lineup. Namun **belum** menggunakan diagram lapangan sebagai editor utama, katalog liga/negara yang bisa dinavigasi, potret atlet yang berizin, pilihan preset formasi, atau layar pengaturan taktik ala game konsol. Inilah ruang implementasi B0/B3; hindari mengerjakan ulang layanan data yang sudah baik.

## Penerimaan B0/B3 (otomasi dan visual)

- [ ] Pemilihan dua klub tidak identik; identitas dan sumber dapat diperiksa; status demo/real dibedakan jelas.
- [ ] Diagram lapangan sesuai slot simulasi (5v5); kartu player menampilkan nomor/nama/posisi/OVR `—` bila tidak diketahui.
- [ ] Memilih titik lapangan menyorot pemain, menampilkan bangku cadangan yang relevan, dan menukar susunan tanpa duplikasi; pergantian penjaga gawang tetap valid.
- [ ] Formasi dan lineup disimpan dengan ID pemain stabil, tetap ada setelah impor dan transfer apabila pemain memenuhi syarat; revalidasi dijelaskan.
- [ ] Penerapan susunan membuat match memakai pemain yang dipilih dan replay tidak berubah setelah pembaruan sumber.
- [ ] Tes unit/integrasi dan Playwright browser, termasuk keyboard dan viewport sempit, lulus; screenshot dibandingkan dengan struktur referensi.
- [ ] Tahap perluasan 11v11 hanya diterima setelah engine/aturan/animasi/AI sudah mendukung jumlah pemain dan slot yang sesuai.

## Urutan implementasi

1. **B0.1**: diagram 5v5 pada modal existing sebagai preview real-time (tanpa mengubah kontrak lineup).
2. **B0.2**: editor klik slot + panel cadangan + pemindahan terkontrol, dukungan keyboard/touch.
3. **B0.3**: browser regression, snapshot tampilan, mobile responsiveness, integrasi sim.
4. **B0.4**: navigasi klub berdasarkan liga/negara dan preset taktik hanya setelah data kategorinya tersedia.
5. **E**: arsitektur formasi 11v11 dan variasi seperti 4-2-2-2 setelah fitur match yang mendukung tersedia.


## Arsip keputusan B0.3 — historis, digantikan mode-aware (26 Desember 2026)

**Kedua tim wajib tampil pada layar manajemen yang sama.** Jangan menyembunyikan salah satunya ketika memilih pengaturan. Pada desktop lebar, kedua tim ditampilkan berdampingan; di masing-masing tim, **diagram formasi berada di kiri dan daftar pemain inti/cadangan di kanan**, bukan di bawah. Ketika layar mengecil, kedua tim masih tersedia dengan scroll; daftar tetap berada di sisi lapangan, bukan berpindah ke bawah. Navigasi Tim Kamu/Lawan hanyalah pintasan fokus.

Menu konsol yang ditampilkan:

- **Klub:** cari dan pilih klub nyata/impor atau demo pada masing-masing sisi. Tidak mengarang liga yang tidak ada dalam data.
- **Susunan:** pilih pemain dari lapangan, ganti dari cadangan dan tukar posisi, dengan validasi GK/duplikat dan opsi kontrol manual lanjutan.
- **Formasi:** formasi 1–2–1 (4 pemain lapangan + kiper) benar-benar didukung; reset susunan terpisah untuk kedua tim. Alternatif 11v11 belum aktif.
- **Taktik:** preset sederhana bertahan/seimbang/menyerang memengaruhi posisi pemain pendukung tanpa bola di mesin pertandingan; tidak disebut sebagai sistem taktik lengkap EA FC.
- **Peran:** penunjukan kapten yang tetap cocok dengan lineup serta disimpan di snapshot pertandingan. Peran corner/penalti belum tersedia karena aturan 5v5 prototipe belum lengkap.
- **Pemain:** profil/atribut berdasarkan data yang benar-benar tersedia, tanpa rating EA/PES palsu.
- **Data:** status provider, impor/ekspor katalog yang telah ada, dan sumber/timestamp.

Keputusan ini menggantikan usulan awal untuk hanya menampilkan satu tim pada satu waktu. Referensi EA Sports FC/FIFA/PES digunakan untuk alur interaksi dan hierarki, tetapi Hyperfootball tetap memakai identitas visual orisinal. Penerimaan memerlukan screenshot desktop yang memperlihatkan kedua tim dan dua panel pemain di samping lapangan, serta tes mobile, interaksi, snapshot dan WebGL.


## Arsip implementasi B0.3.2 — historis, digantikan mode-aware (26 Desember 2026)

- **Prinsip yang diwajibkan:** layar penuh dengan **dua tim secara bersamaan**; setiap tim menempatkan formasi di kiri dan **seluruh inti/cadangan di kanan**. Kedua sisi dapat diedit independen, tidak bergantian satu tim fullscreen. Pada mobile, konten tetap berdampingan di dalam scroll horizontal; tambahkan shortcut roster lebih mudah pada tahap lanjutan.
- **Pola visual:** mengambil inspirasi dari struktur pengaturan skuad FIFA/EA FC dan PES/eFootball, tetapi memakai lambang dan siluet orisinal, tidak menyalin scan wajah, foto pemain, grafis UI atau rating resmi.
- **Menu yang berfungsi:** pemilihan klub dua direktori pencarian, susunan, tiga formasi 5v5, tiga pendekatan taktik, penunjukan kapten, detail atribut berdasarkan profil sumber, impor/ekspor dan metadata provider.
- **Formasi playable:** `diamond` 1–2–1, `shield` 2–1–1, `spear` 1–1–2, masing-masing mempertahankan lima slot kontrak simulasi `GK,CB,LM,RM,ST`. Label peran pada tampilan mengikuti bentuk (misalnya LB/RF) dan pemain yang terpasang di luar posisi aslinya diberi indikator. Identitas role engine tetap pada kontrak 5v5 yang sekarang; ini **bukan** mesin aturan/peran 11v11.
- **Semantik penggantian:** pilih titik lapangan lalu cadangan, atau pilih cadangan terlebih dahulu kemudian tentukan titik lapangan. Validasi posisi kiper dan pemain unik tetap berlaku; seluruh perubahan pada draft hingga diterapkan.
- **Penerimaan:** CI [51945006113](https://github.com/gunawan043/hyperfootball/actions/runs/51945006113) **260/260** tes dan build lulus; browser [51945006099](https://github.com/gunawan043/hyperfootball/actions/runs/51945006099) Chromium/WebGL2 lulus dengan screenshot awal dua tim, menu formasi dan mobile. Screenshot tambahan opsional yang melewati batas waktu tidak boleh dianggap bukti QA visual; browser asserts utama lulus.
- **Penyempurnaan yang belum selesai:** tampilan wajah pemain berizin/berkualitas, navigasi liga dan negara dari data provider, instruksi individu lanjutan, set-piece, 11v11, pengaturan kontroler penuh, dan deployment Site. Jangan klaim setara produk FIFA/PES pada hal-hal ini.


## Arsip B0.4b — bench-only tetap berlaku, aturan dua tim selalu sudah diganti (2026-12-26)

**Aturan desain terbaru (menggantikan uraian B0.3.2):** layar manajemen selalu menampilkan kedua tim. Untuk **setiap** tim, lapangan formasi berada di kiri, dan panel di kanan memuat **pemain cadangan saja**. Kelima pemain inti cukup ditampilkan sebagai marker di lapangan. Jangan mengembalikan daftar pemain inti atau kandidat pertukaran pemain inti ke panel kanan.

- **Pergantian:** pilih pemain inti pada lapangan lalu cadangan di kanan, atau pilih cadangan dahulu lalu marker di lapangan. Semua cadangan tetap terlihat; pilihan tidak kompatibel (misalnya pemain lapangan untuk GK) dinonaktifkan ketika posisi ditentukan.
- **Tukar posisi pemain inti:** pilih marker pemain pertama kemudian marker pemain kedua pada lapangan. Pertukaran posisi lapangan bersifat atomik, tidak melalui daftar kanan. GK tidak bisa ditukar dengan pemain lapangan. Seleksi direset seusai tindakan agar tidak terjadi pertukaran tak sengaja.
- **Layar ponsel:** `Lapangan` / `Daftar Pemain` tetap tersedia di luar area gulir vertikal. Ketika pengguna bergeser ke kanan, panel itu tetap merupakan bench, bukan starting five. Kedua tim masih tersedia.
- **Instruksi taktik:** tiap tim punya instruksi menyerang dan bertahan independen untuk posisi `CB/LM/RM/ST`: seimbang/maju/jaga posisi serta seimbang/tekan/jaga bentuk. Instruksi melekat pada *slot* posisi dan memengaruhi target AI tanpa mengganggu kontrol manual atau koridor penerima umpan.
- **Bola mati:** eksekutor sepak pojok dan tendangan ke dalam dapat dipilih dari keempat pemain lapangan inti tiap tim. ID disimpan di snapshot; simulator benar-benar memakainya saat restart, dengan pilihan otomatis terdekat sebagai fallback. Penunjukan kapten tetap tersedia. **Belum ada** mesin penalti, offside, pelanggaran lengkap atau 11v11.
- **Bukti:** PR [#14](https://github.com/gunawan043/hyperfootball/pull/14) merged; [CI 51953246008](https://github.com/gunawan043/hyperfootball/actions/runs/51953246008) lulus **274/274 tes** dan build; [WebGL/Chromium 51953245998](https://github.com/gunawan043/hyperfootball/actions/runs/51953245998) lulus termasuk pergantian, pertukaran pemain, navigasi ponsel, taktik, dan bola mati. Sebagian screenshot opsional mengalami timeout, tetapi assertion interaksi dan WebGL utama lulus. Hasil awal screenshot desktop sudah ditinjau.
