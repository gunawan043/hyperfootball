# Hyperfootball

Prototipe **v0.7.2** untuk proyek **Fifa Game**: pertandingan sepak bola **5 lawan 5** dan latihan serangan 3D di browser, menggunakan Three.js. Arah pengembangannya adalah *Hyperrealistic Simulation*, dengan PES/eFootball sebagai referensi tempo, bobot gerakan, kontrol bola, dan pentingnya posisi. Model, jersey, lingkungan, dan skuad demo dibuat secara orisinal; identitas klub/pemain dari impor disertai sumbernya.

## Mode utama 11v11 dengan klub nyata · latihan 5v5

**Pembagian mode resmi Hyperfootball:** 11v11 untuk **pertandingan utama**, dan 5v5 untuk **latihan**. Mode latihan teknik 2v1 tetap tersedia sebagai alternatif di halaman 5v5.

- **MAIN 11V11 · KLUB NYATA (2D prototipe):** atur `FOOTBALL_TEAM_IDS` pada server dengan **minimal dua ID klub resmi** (API default tanpa allowlist hanya memverifikasi satu klub), kemudian buka `/full-match-lab.html?mode=real`. Sistem otomatis mencoba memuat sumber skuad terverifikasi dari API-Football melalui Worker server `/api/squads`. Dua klub nyata berlainan, masing-masing memiliki setidaknya 11 pemain termasuk penjaga gawang, wajib tersedia agar tombol pertandingan dapat digunakan. Pengguna dapat memilih kedua klub, formasi, dan satu/dua pemain lokal. Jika API kosong, tidak tersedia, atau hanya menyediakan satu klub sah, tombol **MULAI PERTANDINGAN 11V11** terkunci; klub demo hanya muncul sebagai pratinjau dengan pesan **bukan pertandingan nyata**. Mode demo eksplisit tetap tersedia lewat `/full-match-lab.html`, tetapi tidak pernah disamarkan sebagai klub nyata. Hasil pertandingan nyata ini tidak memodifikasi liga/karier demo sampai ada migrasi dan penyimpanan resmi.
- **LATIHAN 5V5 (WebGL 3D):** buka `/?practice=5v5`. Sparing latihan lima melawan lima memakai engine pertandingan 5v5 dengan skor, waktu, umpan, tendangan dan replay. Pengguna dapat memakai klub nyata yang terbaca dari API jika ada, atau tim demo. Mode ini **bukan** kompetisi/karier 5v5, dan bukan drill lama 2v1. Pembukaan tautan tidak otomatis mengubah penyimpanan lineup/klub milik pengguna; perubahan permanen perlu dipilih eksplisit lewat Team Management.
- **LATIHAN TEKNIK 2V1:** pilihan terpisah pada halaman latihan 5v5; tujuannya latihan kombinasi, dribel, dan penyelesaian.
- **Batas data:** data API yang terverifikasi di sini adalah identitas/skuad klub dan pemain dari penyedia. Ini **bukan** bukti atribut OVR, wajah, model 3D, transfer, scouting/lisensi resmi, atau keberhasilan autentikasi API produksi. Tampilan pertandingan 11v11 masih **2D top-down** dan membutuhkan `API_FOOTBALL_KEY` sebagai secret hosting dan binding D1 yang benar untuk benar-benar bermain menggunakan klub nyata.
- Gunakan path di atas dengan **URL Site yang sudah dideploy**, bukan alamat repository GitHub. CI, build, dan tes dengan mock API tidak membuktikan deployment dan ketersediaan data pemain live.

## Aktivasi data pertandingan 11v11 nyata — pemeriksaan yang aman

Dua komponen berbeda diperlukan: **kode integrasi** (sudah ada) dan
**kunci API-Football yang diterbitkan untuk akun pengelola** (harus disetel
pada hosting; tidak bisa didapat dari commit atau tes mock). Daftar ID klub
dan cache D1 tidak membuktikan kunci benar-benar aktif saat ini.

1. Buat/akses akun pada [dashboard API-Football](https://dashboard.api-football.com/) dan dapatkan kunci API pribadi dari penyedia. Jangan pernah menaruh key di Git, URL, tangkapan layar, issue, atau chat.
2. Pada secret environment Site/Worker, atur **`API_FOOTBALL_KEY`**. Pastikan D1 terhubung menggunakan binding **`DB`** dan tabel dalam `drizzle/0000_roster_cache.sql` sudah dimigrasikan.
3. Setel **`FOOTBALL_TEAM_IDS`** di konfigurasi **server** menjadi **dua hingga delapan ID klub resmi yang berbeda**, misalnya dua ID valid yang diperoleh dari dashboard penyedia. Tanpa allowlist, implementasi default hanya mengambil satu klub dan pertandingan utama 11v11 tetap terkunci.
4. Deploy aplikasi. Endpoint publik **`GET /api/roster-status`** hanya memeriksa konfigurasi/cache server, tanpa panggilan ke API-Football. Mode 11v11 menampilkan petunjuk yang berbeda untuk secret tidak ada, database belum siap, daftar ID tidak valid, atau jumlah klub kurang dari dua.
5. Setelah status server **`configured`** dan sedikitnya dua klub diizinkan, game membaca **`GET /api/squads`**. Tombol **MAIN 11V11** hanya terbuka bila respons berisi **dua klub berbeda yang valid dengan minimal 11 pemain dan kiper**. Kegagalan API tidak boleh disamarkan sebagai pertandingan klub nyata.
6. Verifikasi Site yang sudah dideploy tanpa membawa secret ke komputer klien: `npm run check:live-api -- https://url-site-anda.example`. Perintah ini juga menolak Site yang hanya mengembalikan satu klub. Pemeriksaan tersebut dapat memicu pembaruan skuad apabila cache kedaluwarsa; **roster cache yang terbaca bukan bukti autentikasi provider saat ini**.

API-Football menggunakan header `x-apisports-key`, dan endpoint skuad
`/players/squads?team=...` direkomendasikan diperbarui secara berkala;
lihat [dokumentasi resmi](https://www.api-football.com/documentation_v3).
Key hanya digunakan dari Worker server, bukan browser.

## UI-05 — Team Management: cadangan di kanan lapangan

Team Management untuk permainan 5v5 kini menempatkan **semua pemain inti
hanya pada lapangan formasi**, sementara daftar di **kanan lapangan**
khusus pemain cadangan. Panel cadangan dapat digulir ketika skuad
lebih besar. Pada satu pemain manusia, hanya ada satu panel manajemen;
pada multiplayer lokal dua manusia, kedua lapangan beserta bench
masing-masing terlihat sekaligus. Tata letak tetap horizontal saat
layar kecil, dengan panel bench dipersempit.

Penggantian pemain tetap dilakukan dengan memilih marker lapangan
dan cadangan; menukar posisi dua pemain inti tetap lewat marker.
Mode pertandingan utama **11v11 nyata** tetap terpisah dari
**latihan 5v5** dan tidak dipengaruhi layout ini.

## DATA-08 — penghitung kuota Worker pada pertandingan dan latihan

Layar pertandingan 11v11 dan shortcut latihan 5v5 kini menampilkan
**jumlah request Worker hari ini, sisa anggaran internal, status cache klub,
sisa jatah per menit dan jadwal reset 00.00 UTC (08.00 WITA)**.
Periksa ulang di 11v11 memakai tombol **CEK KUOTA · TANPA REQUEST
PENYEDIA**. Tombol ini hanya membaca
`GET /api/roster-status`, tanpa mengurangi kuota API-Football.

Informasi ini berasal dari penghitung **Worker Hyperfootball (80/hari,
8/menit)**, bukan jaminan sisa kuota total akun penyedia (100/hari,
10/menit). Pemakaian penyedia oleh aplikasi lain tidak tercatat di D1.
Jika provider melaporkan sisa 20 atau kurang, UI memberi
peringatan bahwa Worker menahan request baru. Metadata cache
yang lama tetap dapat dibaca selama data terakhirnya valid.
Jika Site menjalankan versi lama atau D1 tidak siap, angka kuota
**tidak dibuat-buat**. Kunci API tidak pernah dikirim ke browser.

## DATA-07 — statistik musim pemain opsional, hemat API Free

Layar 11v11 sekarang menyediakan pembaca **statistik performa musim pemain**
(pertandingan, menit, gol, assist dan kartu) berdasarkan respons asli API-Football,
bukan atribut game atau rating OVR FIFA. Statistik **tidak diunduh otomatis** saat
memilih klub atau memulai pertandingan: pengguna harus menekan
**LIHAT STATISTIK MUSIM**. Fitur ini **mati secara default**.

Konfigurasikan pada Site, sebagai variabel server (bukan URL atau frontend):
- `FOOTBALL_ENRICH_PLAYER_STATS=1` untuk mengaktifkan.
- `FOOTBALL_STATS_SEASON=2024` sebagai contoh format musim empat digit.
  Pilih musim yang memang diizinkan oleh paket Free pada akun penyedia.
- `FOOTBALL_TEAM_IDS` tetap membatasi ID klub yang boleh diminta.
  Tanpa allowlist, statistik tidak dapat diminta.

Sumber read-only `GET /api/player-stats?team=ID&page=1` memakai
**D1 cache 7 hari per klub/musim/halaman**, menagih anggaran quota Worker
80/hari dan 8/menit yang sama dengan skuad. Maksimal **tiga halaman per
klub per musim**, karena keterbatasan Free; pemain/kompetisi yang tidak
tercakup ditandai belum tersedia dan tidak dianggap punya statistik nol.
Data statistik tidak ditulis kembali sebagai atribut FIFA atau hasil karier.

Perkiraan biaya tambahan untuk dua klub yang masing-masing memerlukan dua
halaman: maksimal **empat request pertama**, kemudian nol selama cache valid.
Membuka pertandingan 11v11 atau latihan 5v5 tidak memanggil endpoint ini.

## DATA-06 — profil stadion dan sejarah klub tanpa request baru

Dengan `FOOTBALL_ENRICH_TEAM_METADATA=1`, satu respons
`/teams?id=ID` yang sudah disimpan selama **30 hari** sekarang juga
menyertakan **tahun berdiri, nama/kota stadion, kapasitas dan jenis
permukaan lapangan**, hanya jika penyedia benar-benar melaporkannya.
Nilai ini berasal dari respons yang sama dengan negara klub, sehingga
**tidak menambah request di atas biaya metadata opsional sebelumnya**.
Jika metadata negara lama masih di cache, profil baru baru terlihat
sesudah cache metadata 30 hari tersebut diperbarui.

Team Management 5v5 dan pemilihan klub pertandingan utama 11v11
menunjukkan profil terverifikasi yang tersedia. Penanda cache lama
tetap disimpan. Game tidak menebak liga, stadion, tahun berdiri,
rating OVR, lisensi atau wajah/model pemain. URL logo/foto/stadion
dari API tidak diunduh otomatis.

## DATA-05 — 100 request/hari API-Football Free, aman untuk 11v11

Sumber gratis dibatasi **100 request per hari** dan **10 per menit**; Worker
Hyperfootball sekarang sengaja menggunakan batas lebih konservatif:
**80 per hari dan 8 per menit** melalui reservasi atomik pada D1.
Semua pemain berbagi cache skuad **7 hari**, bukan memanggil API sekali
per pembukaan game. Negara klub melalui `FOOTBALL_ENRICH_TEAM_METADATA=1`
opsional dan disimpan **30 hari**. Header kuota penyedia yang menunjukkan
sisa 20 atau kurang menghentikan request tambahan hingga reset UTC.

Status `GET /api/roster-status` kini juga menampilkan `quota` (kuota
**Worker ini**, bukan total sisa akun penyedia), tanpa memakai kuota
provider. Sampai 8 klub nyata dapat dikonfigurasi; data pemain terperinci
dan statistik semua liga tidak bisa dijamin lengkap dengan paket gratis,
apalagi OVR dan wajah 3D yang tidak tersedia pada skuad.
Lihat [rencana kuota, biaya per klub dan keterbatasan](docs/API_FREE_TIER_BUDGET.md).

## DATA-04 — audit kesegaran cache dan pembacaan aman (27 Desember 2026)

Sesudah DATA-03, lapisan API-Football diperkuat tanpa menambah kuota provider:

- **GET `/api/roster-status`** kini mengembalikan `cache.cachedClubs`, `freshClubs`, `staleClubs`, `retryingClubs`, dan `lastFetchedAt` dari cache D1 yang sudah ada. Endpoint ini hanya membaca database, tidak menggunakan key untuk memanggil provider, dan tidak membocorkan ID klub, nilai secret, atau respons upstream. Status `configured` dan `lastFetchedAt` **bukan** jaminan autentikasi API masih berlaku saat ini.
- Flag `source.stale` dari Worker kini **dipertahankan** lewat validasi, penggabungan katalog, penyimpanan, dan pemuatan kembali. Sebelumnya metadata normalisasi menghapus flag tersebut, sehingga pengguna kehilangan informasi bahwa data memakai cache lama.
- Antarmuka Team Management menampilkan jumlah klub stale dan tanggal pengambilan tertua. Sumber yang gagal tidak mengganti draft; status `unavailable` dipertahankan sebagai respons yang aman.
- Pembacaan `/api/squads` pada antarmuka utama dan Advanced memakai satu klien bersama yang membatasi **2 MiB saat streaming**, bukan sesudah seluruh payload dialokasikan oleh `response.text()`. Respons terlalu besar, rusak, atau bukan JSON ditolak tanpa memodifikasi roster lokal.
- Perilaku sinkronisasi tetap berdasarkan menu dibuka, dengan 7 hari TTL skuad dan backoff 30 menit. Tidak ada biaya API tambahan dari endpoint diagnostik ini.

Untuk memeriksa Site yang sudah dideploy **tanpa pernah mengirim secret**, jalankan dari repository:

```sh
npm run check:live-api -- https://alamat-site-anda.example
```

Opsional, setel `HYPERFOOTBALL_EXPECT_REVISION` ke awalan SHA commit `main` yang hendak diperiksa. Pemeriksaan memvalidasi `/api/version`, kesiapan `/api/roster-status` dan katalog `/api/squads` melalui HTTPS, serta melaporkan jumlah klub, status kedaluwarsa, dan tanggal sumber tanpa menampilkan nama pemain, ID klub, atau API key. **Pemeriksaan roster dapat menghabiskan satu panggilan provider jika cache sudah kedaluwarsa; status konfigurasi saja tidak menambah kuota.** Output `providerCurrentAuthVerified:false` disengaja: memperoleh katalog cache bukan bukti bahwa token masih berhasil digunakan saat ini.

**Penerimaan live tetap terpisah:** setelah secret `API_FOOTBALL_KEY`, binding D1, dan Site deployment disiapkan, panggil `/api/roster-status` untuk melihat kesiapan & kesegaran cache, lalu panggil `/api/squads` untuk menguji autentikasi/data terkini secara nyata. Tanpa itu, tes mock/CI tidak boleh dipakai untuk mengklaim sudah terhubung ke provider produksi.

## DATA-03 — aktivasi aman API-Football (27 Desember 2026)

**Status implementasi:** Worker/D1 dan Team Management memakai arsitektur yang sudah terintegrasi; fase ini menambahkan pemeriksaan kesiapan konfigurasi, metadata negara klub berdasarkan ID penyedia, dan usia pemain nyata yang benar-benar dilaporkan. **Panggilan live belum dinyatakan berhasil hanya karena tes mock dan build lulus.**

### Menyiapkan sumber live

1. Dapatkan key API-SPORTS melalui [dashboard API-Football](https://dashboard.api-football.com/). Simpan sebagai **secret server** `API_FOOTBALL_KEY` pada lingkungan hosting Site/Worker (bukan pada kode frontend, URL, commit, atau `VITE_*`).
2. Pastikan binding D1 bernama **`DB`** aktif dan migrasi `drizzle/0000_roster_cache.sql` telah diterapkan. Build membawa konfigurasi deployment `.openai/hosting.json` tanpa menyimpan nilai API key.
3. (Opsional) Tetapkan `FOOTBALL_TEAM_IDS` ke 1–8 ID tim resmi dari provider (dipisahkan koma). Tanpa konfigurasi ini, Worker memakai hasil pencarian unik *Al Nassr, Saudi Arabia* dan tidak menebak ID tim.
4. (Opsional) Isi `FOOTBALL_ENRICH_TEAM_METADATA=1` bila ingin filter negara klub. Ini meminta `/teams?id=...` **sekali per klub dalam 30 hari** menggunakan cache D1; nilainya `0` secara default untuk menghemat kuota.
5. Deploy Worker dengan binding tersebut. Buka **GET `/api/roster-status`**: `configured` berarti secret, konfigurasi, binding dan tabel cache ada, **bukan** bukti provider dapat diakses. `unconfigured`, `invalid-configuration`, atau `storage-unavailable` menjelaskan hambatan tanpa mengungkap kunci.
6. Buka Team Management pada 5v5 sehingga **GET `/api/squads`** dipanggil oleh klien. Hanya respons `ready`/`partial` dengan katalog sesuai identitas API yang menunjukkan data sungguhan diterima. Periksa nama klub, player ID, tanggal fetch dan status stale sebelum mengklaim sinkronisasi produksi selesai.
7. Buka **11v11 LAB** dan tekan **MUAT KLUB API**. Bila ada setidaknya satu skuad asli dengan 11 pemain dan penjaga gawang, mode **LAGA PERSAHABATAN API** terbuka. Pilih klub nyata melawan klub nyata kedua (jika tersedia) atau klub demo. Match ini sengaja terpisah dari liga dan karier offline, dan hasilnya tidak tersimpan di ledger musim.

### Jaminan data

- Identitas klub dan pemain diambil dari `/players/squads?team=...` dengan namespace ID penyedia; usia tersimpan **hanya bila provider menyediakannya** (12–75 tahun yang valid). Nama tim dan negara tidak ditebak.
- Metadata negara opsional berasal dari **`/teams?id=...` dengan ID yang cocok persis**; liga tidak diisi tanpa bukti. Nilai posisi umum seperti `Defender` tidak dianggap sebagai posisi scouting spesifik.
- Angka OVR dan atribut kemampuan tetap tidak dinilai (`—`) sampai ada penilaian yang berizin dan terverifikasi. Foto pemain tidak otomatis dimuat; model 3D tetap generik.
- Cache skuad 7 hari, metadata negara 30 hari, refresh menggunakan lease D1 serta backoff 30 menit. Kegagalan metadata tetap mengembalikan skuad yang valid sebagai `partial`; kegagalan feed utama tidak boleh mengganti roster lokal.
- Endpoint publik tidak menyediakan `force refresh`, arbitrary team ID, API key, atau proxy umum; quota ditahan pada allowlist server. **API tersedia di Team Management 5v5 dan laga persahabatan terpisah di 11v11 LAB** setelah sumber siap. Liga/karier 11v11 tetap memakai klub fiktif agar transfer dan hasil historis tidak tertimpa roster live tanpa migrasi yang aman.
- Tidak ada kredensial produksi yang disimpan di repository atau diunggah ke tes. Pengujian unit menggunakan penyedia tiruan; pemeriksaan langsung membutuhkan pengaturan secret dan Site yang sesungguhnya.

Acuan resmi: [API-Football v3](https://www.api-football.com/documentation-v3) (Authentication, Teams, Players/Squads).

## Integrasi DATA-02

Gunakan Node.js 24 dan jalankan `npm ci`, `npm test`, lalu `npm run build`. Untuk pratinjau lokal, jalankan `npm run dev`. Endpoint skuad tersedia melalui Worker, dengan binding DB dan migrasi di `drizzle/`. Konfigurasi hosting publik tidak memuat ID proyek produksi. Atur ID proyek sendiri saat melakukan deployment. Simpan API_FOOTBALL_KEY hanya sebagai secret server.

Worker memeriksa kepemilikan kunci cache sebelum menyimpan hasil. Jika dua klub mengirim ID pemain yang sama, endpoint mengembalikan HTTP 503 tanpa katalog agar skuad lokal tetap tersedia. Konflik bisa bertahan sampai cache klub diperbarui. Hasil pencarian Al Nassr yang sudah kedaluwarsa ditandai dengan status partial. Pembaruan dipicu saat diakses dengan masa cache skuad tujuh hari.

## Pemilihan umpan AI — pembaruan v0.7.2

Pemain AI lapangan sekarang menilai umpan menuju proyeksi posisi penerima, sesuai arah tendangan nominal yang dipakai simulasi. Pilihan mempertimbangkan perlambatan bola serta posisi, momentum, dan perkiraan jangkauan lawan. Kandidat yang terlalu berisiko ditolak sebelum diberi nilai taktis. Ketika seluruh jalur tidak aman, pemain mempertahankan atau menggiring bola; batas waktu penguasaan tidak lagi memaksa umpan ke jalur tersebut. Peluang tembakan tetap mengikuti aturan pertandingan yang tersedia.

Pemilihan bersifat deterministik dan memakai snapshot pertandingan serta atribut individual. Kontrol umpan pengguna, distribusi kiper, pelepasan tendangan, identitas pemain, dan replay tetap memakai kontrak yang sudah ada. Estimasi intersepsi masih merupakan pendekatan dua dimensi; penyimpangan teknik umpan dan gerak vertikal bola tidak dihitung sepenuhnya. Ini bukan jaminan bahwa setiap umpan yang dipilih akan berhasil atau klaim AI setara PES/eFootball.

Modul berada pada `src/ai-pass-selection.js`, dengan adapter pada `src/match-simulation.js`. Bukti penerimaan mencakup jalur depan tertutup dengan opsi samping terbuka, semua opsi berisiko, gerak lawan dan penerima, hasil seri deterministik, simetri arah serangan, serta tendangan fisik setelah integrasi.

Suite gabungan PM: **213/213 tes otomatis lulus**, tanpa tes gagal, dilewati, atau dibatalkan. Bukti CPU ini memeriksa perilaku dan regresi; kalibrasi rasa bermain tetap memerlukan penilaian interaktif. Model atlet v2 masih dalam penerimaan VISUAL-01 dan belum termasuk pembaruan ini.

## Profil pemain selama transfer bertahap — perbaikan v0.7.1

Profil independen sekarang dapat tetap tersimpan ketika pembaruan klub asal menghapus pemain lebih dahulu, sementara klub tujuan baru berhasil diperbarui belakangan. Riwayat `playerHistory` menyimpan identitas dan profil terpisah dari keanggotaan klub; pemain yang sudah keluar tidak dimunculkan kembali dalam skuad lama. Saat ID yang sama muncul di klub tujuan, penilaian, sumber penilaian, metadata, serta penampilan yang sesuai dapat dipulihkan dari riwayat. Penilaian eksplisit yang baru tetap menjadi acuan utama.

Riwayat dipertahankan melalui serialisasi JSON dan jalur pemuatan ulang browser. Katalog lama tanpa riwayat tetap didukung. Batas riwayat adalah **128 profil yang sedang tidak terdaftar pada klub dalam katalog**; data yang tidak valid atau gabungan yang melebihi batas ditolak secara atomik agar profil yang sudah tersimpan tidak dibuang diam-diam. Atribut pemain yang belum dinilai tetap kosong, dan validasi mencegah kalibrasi demo dipasangkan ke identitas nyata melalui riwayat.

Perbaikan ini berasal dari peninjauan PM atas DATA-01. Koneksi API-Football live tetap memerlukan secret server; keberhasilan perbaikan transfer tidak menyatakan bahwa akses penyedia sudah aktif.

Pemeriksaan patch: **190/190 tes otomatis lulus**, termasuk enam regresi baru untuk transfer bertahap, pemuatan ulang, profil tanpa rating, prioritas penilaian baru, validasi riwayat, dan penolakan overflow tanpa mutasi. Pemeriksaan ini berjalan pada CPU; patch tidak menambah klaim pemeriksaan visual GPU.

## Manajemen skuad dan koneksi data — pembaruan v0.7

Pilih **Atur skuad** di menu pertandingan. Setiap sisi memilih satu klub dan lima pemain pada posisi **GK, CB, LM, RM, ST**. Daftar cadangan menampilkan pemain lain yang tersedia. Memilih pemain yang sudah menempati slot lain menukar dua posisi tersebut; penjaga gawang hanya bisa menempati GK. Pilihan klub yang sama pada kedua sisi ditukar, dan identitas pemain yang sama tidak dapat dimainkan pada dua tim sekaligus.

NUSA FC dan SAMUDRA sekarang memiliki **sembilan pemain fiktif** masing-masing: lima starter yang sudah ada dan empat cadangan orisinal. Tombol **Gunakan susunan** menerapkan draft pada sesi berikutnya. **Batal** tidak mengubah susunan sebelumnya. Susunan disimpan di browser; bila penyimpanan penuh atau ditolak browser, pilihan tetap berlaku untuk sesi saat ini dengan pemberitahuan agar mengekspornya.

Susunan melekat pada snapshot pertandingan. Reset, kickoff, dan replay mempertahankan nama klub, identitas pemain, serta versi penilaian yang dipakai. Perubahan katalog tidak mengubah pertandingan yang sedang berjalan. ID pemain penyedia dipisahkan dari ID slot simulasi, sehingga nama pemain asli tidak mewarisi atribut demo yang kebetulan sebelumnya menempati slot tersebut. Mode latihan tetap memakai roster latihan.

### Data API-Football

Situs menyediakan **GET `/api/squads`** melalui Worker dengan cache D1. Saat menu skuad dibuka, klien memeriksa sumber. Server memperbarui salinan yang berumur lebih dari **tujuh hari**, dengan penguncian agar permintaan bersamaan tidak menggandakan panggilan penyedia. Jika penyedia gagal atau kuota habis, salinan terakhir tetap tersedia dengan status sebagian/stale dan tanggal pengambilan asli. Percobaan ulang diberi jeda 30 menit. Pembaruan terjadi ketika menu dibuka; ini bukan pekerjaan terjadwal yang berjalan saat tidak ada pengunjung.

Koneksi membutuhkan secret server **`API_FOOTBALL_KEY`**. Jika key belum dikonfigurasi, UI menyatakan **Sinkronisasi belum terhubung** dan tidak melakukan panggilan penyedia. Setelah key terpasang, konfigurasi awal mencari satu klub **Al Nassr di Saudi Arabia** melalui endpoint tim; ID tidak ditebak atau dicocokkan hanya dari nama pemain. Pengelola dapat mengisi **`FOOTBALL_TEAM_IDS`** dengan satu hingga delapan ID klub yang dipisahkan koma untuk mengganti pilihan itu. Nilai key hanya dipakai pada header server ke domain API-Football, tidak berada di kode klien, katalog, cache D1, atau repository.

Tambahkan key melalui pengaturan environment Sites dengan **`is_secret: true`**, kemudian deploy kembali versi yang sama agar konfigurasi berlaku. Contoh nama variabel tanpa nilai rahasia tersedia di `.env.example`. Endpoint publik tidak menerima ID klub atau parameter force dari pengunjung; daftar klub dikendalikan konfigurasi server untuk membatasi pemakaian kuota.

API-Football menyediakan keanggotaan skuad dan posisi umum. Nilai performa pertandingan tidak diubah menjadi OVR. Atribut yang belum dinilai tetap `null`/`—`; posisi umum seperti Defender juga tidak dianggap sebagai posisi spesifik hasil scouting. Model manusia, wajah, dan seragam masih generik. Profil dapat diberi kalibrasi dan aset penampilan tersendiri kemudian tanpa mengganti identitas tetap pemain.

Acuan integrasi: [dokumentasi API-Football v3](https://www.api-football.com/documentation_v3), bagian Teams, Players/Squads, dan autentikasi. Penyedia menyarankan pemanggilan skuad mingguan. Tanggal **diambil** adalah waktu pengambilan data; tanggal pembaruan dari sumber tetap kosong jika tidak tersedia.

### Impor dan ekspor

**Impor skuad** menerima JSON katalog Hyperfootball atau respons endpoint API-Football **`players/squads`**, maksimal 1 MiB per file. Respons yang salah, error penyedia, hasil yang tidak lengkap, identitas duplikat, atau data tidak valid ditolak tanpa menghapus draft. Katalog dibatasi 16 klub dan 64 pemain per klub. Data dari server yang sudah dinormalisasi mempunyai batas terpisah 2 MiB; cache browser juga dibatasi agar dapat dipulihkan dengan aman.

**Ekspor kedua tim** menghasilkan `hyperfootball-skuad.json` untuk klub yang sedang dipilih. Data yang diekspor mencakup profil serta sumber; tidak memuat API key. Impor tidak menjalankan HTML atau memuat foto/logo dari URL luar. Kalibrasi dan identitas penampilan yang telah dibuat sendiri dipertahankan berdasarkan ID pemain saat keanggotaan klub diperbarui.

### Hosting dan pengujian

Hosting sekarang memakai Worker yang menyajikan hasil build Vite beserta endpoint skuad. Seluruh aset game dibundel dalam artefak Worker; tidak ada dependency baru. Manifest tetap memakai Site dan audience yang sama, dengan binding D1 **DB**. Migrasi schema berada di `drizzle/0000_roster_cache.sql`, diterapkan melalui alur publikasi Sites; handler permintaan tidak membuat atau mengubah schema.

`npm run dev` tetap menjalankan pratinjau frontend Vite. Impor lokal dan pengaturan skuad dapat digunakan di sana, sedangkan koneksi server/D1 tersedia pada deployment Worker. `npm run build` menghasilkan `dist/server/index.js`, manifest, dan migrasi; build memeriksa bahwa HTML, semua aset, dan respons tanpa kredensial dapat disajikan oleh Worker.

Tes katalog memeriksa identitas, nilai kosong, transfer, kalibrasi, validasi lineup, dan snapshot. Tes layanan menggunakan SQLite nyata di memori dengan skema migrasi, serta respons penyedia yang dimock untuk memeriksa cache, penguncian, backoff, respons rusak, batas ukuran, dan kerahasiaan key. Pengujian tersebut belum membuktikan akses akun atau cakupan liga pada API key pengguna; koneksi live baru dapat diuji setelah secret terpasang.

## Profil pemain dan penilaian kemampuan — pembaruan v0.6

Menu **Profil & atribut 360°** menampilkan OVR, posisi utama dan alternatif, kaki dominan, kaki lemah, skill, ringkasan kemampuan, serta atribut rinci. Pada layar sempit, tekan **Lihat atribut** untuk membuka panel. Pilihan posisi pada panel hanya memperlihatkan penilaian untuk posisi tersebut; tidak mengubah formasi atau peran pemain di pertandingan. OVR juga muncul pada kartu pemain yang sedang dikendalikan.

Sistem memakai skala **1–99** dengan bobot orisinal. Format ringkasnya terinspirasi familiaritas game sepak bola: **PAC, SHO, PAS, DRI, DEF, PHY** untuk pemain lapangan; **DIV, HAN, KIC, REF, SPD, POS** untuk kiper. Ini bukan rumus atau data rating resmi EA/Konami. Profil NUSA FC dan SAMUDRA ditandai **Kalibrasi prototipe** dan berfungsi sebagai pemain fiktif untuk menguji sistem.

OVR merupakan ringkasan berbobot sesuai posisi, bukan pengali untuk seluruh kemampuan. Penilaian striker mengutamakan shooting, bek mengutamakan defending dan physical, sedangkan kiper memakai bobot khusus. Perhitungan memakai nilai ringkasan sebelum pembulatan dan membulatkan hasil akhir. Atribut yang tidak tersedia tetap `null`; ringkasan dan OVR yang memerlukan atribut tersebut juga tidak ditampilkan sebagai angka terverifikasi. Profil yang belum dinilai dapat memakai nilai fallback saat menjalankan simulasi, tetapi UI tetap menampilkan tanda kosong.

Kemampuan yang sudah memengaruhi simulasi: kecepatan sprint, akselerasi, kelincahan, pengurasan/pemulihan stamina, penyimpangan umpan pendek/panjang dan finishing, kekuatan tembakan, jarak sentuhan dribel, first touch, antisipasi bek, tackle, keseimbangan, ketahanan duel, serta respons dan jangkauan kiper. Distribusi dan waktu penguasaan bola kiper pada mode pertandingan juga mengikuti atributnya. Penyimpangan teknik deterministik, sehingga replay dan pengujian tetap konsisten. Kaki dominan, kaki lemah, skill moves, serta atribut lain yang belum memiliki mekanik terkait masih berupa metadata profil; tidak ada janji bahwa semua angka telah mempunyai aksi tersendiri.

### Sumber data dan tahap integrasi

Pada **v0.6**, skuad klub asli dan sinkronisasi otomatis belum terhubung. Jalur integrasi tersebut ditambahkan pada v0.7 sebagaimana dijelaskan di atas. Roster demo tetap ditandai sebagai pemain fiktif, dan nilai performa pertandingan dari feed penyedia tidak disamakan dengan atribut kemampuan game.

Penilaian pemain dipisahkan dalam profil yang memiliki identitas, sumber, versi model, status, confidence, atribut dan metadata posisi. Ketika koneksi data sepak bola tersedia, profil dapat dipasangkan ke ID pemain tetap. Perpindahan klub tidak seharusnya menghapus kalibrasi kemampuan atau penampilan. Pertandingan dan replay menyimpan snapshot state; penilaian dalam rekaman tidak dihitung ulang dari database yang berubah.

Acuan format dan perilaku, diperiksa 26 Desember 2026:

- [EA SPORTS FC Player Ratings](https://www.ea.com/games/ea-sports-fc/ratings) — nama kategori ringkasan dan OVR.
- [eFootball v5.0 information](https://www.konami.com/efootball/en/page/v5/versioninfo_v5-00) — contoh hubungan atribut dan perilaku gerak.
- [API-Football guide](https://www.api-football.com/news/post/how-to-get-started-with-api-football-the-complete-beginners-guide) — data skuad dan statistik pertandingan.

Modul tambahan: `src/player-ratings.js` berisi definisi serta perhitungan; `src/player-profiles.js` berisi profil demo dan metadata; `src/player-profile-ui.js` serta `src/player-ratings.css` menampilkan panel. Pengujian penilaian dan dampak gameplay berada pada `tests/player-ratings.test.js` dan `tests/ratings-gameplay.test.js`.

## Pemain, rumput, dan pencahayaan — pembaruan v0.5

Versi ini menambahkan detail material dan cara memeriksanya dari dekat. Sistem gerak, kontak kaki, pertandingan, serta replay dari v0.4 tetap digunakan.

- **Pemain:** jersey memakai pola orisinal dengan detail anyaman, bump, roughness, dan sheen kain. Kulit dan sepatu memiliki peta permukaan tersendiri. Jahitan, tali sepatu, studs, sarung tangan, dan detail wajah ditampilkan sesuai kualitas serta jarak kamera. NUSA FC memakai biru dan SAMUDRA merah; kedua kiper dibedakan dengan emas dan ungu.
- **Lapangan:** variasi warna rumput bekerja pada beberapa skala, dengan area pemakaian halus di tengah, titik penalti, dan mulut gawang. Warna, bump, dan roughness memakai peta terpisah. Detail permukaan mikro mempertahankan skala dua meter per tile pada kedua ukuran lapangan. Rumput 3D menggunakan posisi tetap dan memberi ruang di sekitar garis putih.
- **Suasana:** pilihan **Siang, Senja, dan Malam** mengubah langit, cahaya utama, cahaya pengisi, kabut jarak, serta lampu stadion. Peta lingkungan dibuat secara prosedural; tidak ada unduhan HDR atau aset eksternal. Satu cahaya utama menghasilkan bayangan dinamis pada kualitas Sedang dan Tinggi.
- **Kualitas:** detail wajah, pakaian, dan sepatu berkurang saat pemain jauh dari kamera. Ambang jarak memiliki hysteresis agar detail tidak berganti berulang kali di batas yang sama. Tekstur pemain dibagi dengan reference counting dan resource yang tidak terpakai dibuang saat roster atau mode berubah.

### Memeriksa pemain dari dekat

Di menu awal, pilih **Lihat pemain 360°**. Pilihan pemain mencakup kedua tim serta kedua penjaga gawang pada mode pertandingan. Pada mode latihan, daftar mengikuti roster latihan.

Pilih pemain, ubah **Sudut pandang** dan **Zoom**, lalu bandingkan suasana serta kualitas grafis melalui kontrol di bagian bawah. Sudut 0° menghadap bagian depan pemain; kamera berputar relatif terhadap arah badan. Kamera menjaga tubuh dan sepatu dalam bingkai. Tampilan ini tidak menjalankan jam pertandingan atau AI. Tombol **Kembali** atau `Esc` mengembalikan menu; **Mulai pertandingan** atau **Mulai latihan** masuk ke mode yang sedang dipilih.

Ketika fokus tidak berada pada select atau slider, panah kiri/kanan memutar kamera 15° dan panah atas/bawah mengubah jarak. Kontrol select dan slider tetap memakai perilaku keyboard bawaan browser. Pengaturan suasana dan kualitas di tampilan dekat tersinkron dengan Pengaturan dan disimpan di browser.

### Pilihan kualitas dan indikator FPS

| Kualitas | Rumput 3D lapangan / tepi | Pemain | Bayangan dinamis |
| --- | --- | --- | --- |
| Tinggi | 32.000 / 2.200 instance | Detail dekat lengkap; berkurang menurut jarak | Aktif, peta 2.048 px |
| Sedang | 8.000 / 700 instance | Detail maksimum dibatasi sedang | Aktif, peta 1.024 px |
| Ringan | 0 / 0 instance | Detail rendah; warna, pola jersey, dan nomor tetap | Dimatikan |

Kualitas Ringan juga mematikan bump/roughness rumput dan environment lighting pada material. Geometri rumput menggunakan instancing untuk membatasi jumlah draw call. Pergantian kualitas tidak mengubah simulasi bola, AI, skor, atau waktu pertandingan.

Aktifkan **Pengaturan → Tampilkan FPS** untuk melihat rata-rata frame browser selama sekitar satu detik. Angka ini dihitung dari interval `requestAnimationFrame` yang sebenarnya, bukan langkah waktu simulasi yang dibatasi. Nilai direset ketika tab tersembunyi atau ada jeda panjang. Ini merupakan indikator pada perangkat yang sedang menjalankan game, bukan hasil benchmark GPU yang telah diverifikasi untuk perangkat lain.

## Gerak dan kontak kaki — pembaruan v0.4

Pembaruan ini memperbaiki gerak tubuh, tumpuan kaki, dan hubungan animasi dengan sentuhan bola di **kedua mode**. Input dasar tetap sama.

- **Tumpuan kaki direkam dalam koordinat lapangan.** Telapak yang menapak mempertahankan posisi dan arahnya selama fase tumpuan. Sendi pinggul, lutut, dan pergelangan diselesaikan dengan IK dua tulang, dengan batas jangkauan agar panjang kaki tetap.
- **Badan merespons gerak.** Percepatan, pengereman, perubahan arah, dan kontrol rapat memengaruhi kemiringan badan dan ayunan tangan. Kartu pemain menampilkan petunjuk singkat ketika mengerem, berbelok, menerima bola, atau memulihkan keseimbangan.
- **Kontak berasal dari simulasi bola.** Dribel, umpan, tembakan, penerimaan, dan tackle mencatat waktu, kaki, arah, serta titik kontak. Animasi menggunakan kejadian tersebut untuk mencapai titik sentuhan, melanjutkan ayunan, atau menarik kaki saat meredam bola. Bola tidak dipindahkan untuk mengikuti animasi.
- **Persiapan tembakan mengikuti kaki yang sesuai.** Saat kekuatan tembakan diisi, pose menyiapkan ayunan dengan kaki penopang. Pelepasan umpan atau tembakan tetap langsung ketika bola berada dalam jangkauan yang valid.
- **Duel mendapat respons tubuh.** Standing tackle memiliki pose tersendiri. Kehilangan duel atau benturan tertentu dapat menyebabkan reaksi keseimbangan singkat dan mengurangi kemampuan berakselerasi selama pemulihan. Tidak ada tendangan tertunda yang otomatis dijalankan setelah kehilangan bola.
- **Bayangan telapak mengikuti pose kaki.** Bayangan kontak kecil memakai posisi telapak hasil pose, termasuk ketika kaki terangkat untuk menembak, dan digabung dalam satu instanced draw call.

Sentuhan dribel dibatasi hingga jarak 1,12 m dari pemain; tendangan dan umpan memerlukan bola dalam jarak 1,25 m. Jika bola terlalu jauh, tindakan tidak mengubah kecepatan bola atau menambah statistik, dan pemain mendapat petunjuk untuk mendekati bola. Batas ini masih merupakan pendekatan gameplay. IK membatasi target di luar jangkauan anatomis; sentuhan berat atau sudut ekstrem dapat menghasilkan jangkauan parsial.

Untuk mencoba perubahan, gunakan kamera **Dekat**, sprint lalu lepaskan tombol gerak, belokkan pemain, dan terima umpan sambil menahan **E**. Setelah mencetak gol, pilih **Sentuhan** pada replay untuk menjeda pada frame sentuhan terakhir yang terekam sebelum gol dengan kamera **Pemain**. Gunakan kecepatan **0,25×** untuk melihat tindak lanjutnya.

## Pertandingan 5v5 — mode utama

Mode awal adalah **NUSA FC melawan SAMUDRA**. Pemain mengendalikan satu pemain lapangan NUSA FC; rekan yang lain, seluruh pemain SAMUDRA, dan kedua penjaga gawang dijalankan AI. Kedua tim dapat membangun serangan, kehilangan bola, bertahan, dan mencetak gol.

| Bagian | Pengaturan |
| --- | --- |
| Tim home | NUSA FC |
| Tim away | SAMUDRA |
| Susunan setiap tim | Empat pemain lapangan: CB, LM, RM, ST; ditambah satu GK |
| Ukuran lapangan pertandingan | 48 × 72 meter |
| Bukaan dalam gawang | 7,32 × 2,44 meter |
| Durasi pertandingan | 180 detik waktu permainan aktif |
| Arah serangan NUSA FC | Gawang pada sisi −z; arah tetap sepanjang pertandingan |
| Arah serangan SAMUDRA | Gawang pada sisi +z |

Jam pertandingan berhenti selama jeda, replay, dan tampilan hasil gol atau bola keluar. Saat waktu aktif habis, permainan menampilkan skor akhir dan statistik kedua tim. Durasi ini merupakan satu pertandingan pendek tanpa pergantian babak.

AI mempertahankan bentuk dasar tim, menyediakan dukungan umpan, menekan pembawa bola, serta memilih kesempatan untuk mengoper dan menembak. `Q` mengganti pemain lapangan yang dikendalikan. `F` melakukan **standing tackle**, yaitu usaha merebut bola sambil berdiri; keberhasilannya bergantung pada jarak, ketinggian bola, serta kesiapan pemain.

Kamera **Siaran** mengikuti bola dan pemain aktif di kedua sisi lapangan. Kamera **Dekat** mengikuti aksi dari jarak lebih rendah, sedangkan **Taktikal** mencakup seluruh lapangan. Penanda pemain dan bantuan umpan berlaku untuk bek, gelandang, maupun penyerang. Radar menampilkan sepuluh pemain dan bola.

### Gol dan memulai permainan kembali

Skor bertambah setelah seluruh bola melintasi garis di dalam bukaan gawang. Tiang dan mistar memiliki benturan fisik. Setelah gol dan replay selesai, tim yang kebobolan melakukan kickoff jika waktu masih tersisa; **skor, waktu yang sudah dimainkan, dan statistik pertandingan tetap dipertahankan**.

Aturan bola keluar menggunakan restart sederhana:

- Bola melewati garis samping: **kick-in**, yaitu tendangan ke dalam untuk tim lawan dari penyentuh terakhir.
- Bola melewati garis gawang setelah mengenai pemain bertahan: **sepak pojok** untuk tim penyerang.
- Bola melewati garis gawang setelah mengenai pemain menyerang: **tendangan gawang** untuk tim bertahan.

Pemain dan bola ditempatkan untuk restart setelah pemberitahuan singkat. Aturan ini ditujukan untuk alur pertandingan mini yang bisa dimainkan; aturan kompetisi lengkap belum diterapkan.

`R` di mode pertandingan memulai **pertandingan baru**: skor kembali 0–0, jam kembali 180 detik, dan statistik pertandingan direset. Setelah gol, gunakan **Lanjut Pertandingan** atau `Esc` di replay untuk meneruskan pertandingan yang sama. Jika replay otomatis dimatikan, permainan dilanjutkan setelah pemberitahuan singkat.

## Mode latihan tetap tersedia

Pilih **Latihan** untuk memainkan situasi **dua penyerang melawan satu bek dan satu kiper** pada lapangan 68 × 105 meter. Tiga preset mengubah posisi awal dalam sistem latihan yang sama:

- **Combination:** ruang untuk membangun kombinasi umpan.
- **Finishing:** serangan dimulai lebih dekat ke gawang.
- **Dribbling:** ruang awal untuk membawa bola dan menghadapi bek.

Dalam latihan, `R` mengulang percobaan sambil mempertahankan statistik sesi. Keluar dari replay otomatis memulai percobaan berikutnya. Mode ini tetap berguna untuk membandingkan first touch, kontrol rapat, umpan, serta pengisian kekuatan tembakan dalam situasi yang lebih sederhana.

Tingkat kesulitan `relaxed`, `balanced`, dan `intense` mengubah parameter respons lawan. Pergantian mode membentuk roster dan ukuran lapangan yang sesuai tanpa membuat ulang renderer Three.js.

## Gerak dan kontrol bola

Gerak pemain memakai akselerasi, pengereman, perubahan arah bertahap, sprint, dan stamina. Bola bergerak melalui sentuhan dribel, umpan, serta tendangan, dengan gravitasi, pantulan, hambatan gerak, dan benturan gawang.

Tahan **`E` untuk kontrol rapat**. Gerak menjadi lebih lambat, jangkauan sentuhan lebih pendek, dan pose memakai langkah kecil dengan lutut sedikit menekuk. Kontrol rapat mengesampingkan sprint ketika keduanya ditekan bersamaan.

**First touch** mempertimbangkan kecepatan relatif bola, arah badan, gerak penerima, sprint, dan kontrol rapat. Penerimaan umpan memengaruhi gerak bola berikutnya dan waktu pemulihan kontrol. Animasi menerima bola berlangsung sekitar 0,32 detik. Untuk membandingkan hasilnya, coba menerima umpan saat diam, berlari, sprint, dan menahan `E`.

## Menjalankan secara lokal

Gunakan Node.js **24** dan npm, sesuai runtime yang dipakai untuk build serta tes SQLite. Dari direktori proyek:

```bash
npm install
npm run dev
```

Buka alamat lokal yang ditampilkan Vite. Gunakan browser desktop dengan dukungan WebGL 2 dan keyboard. Jika halaman belum menerima tombol permainan, klik area permainan lalu mulai pertandingan atau latihan. Kontrol sentuh dasar tersedia; desktop menjadi sasaran utama versi ini.

Untuk menghasilkan versi produksi:

```bash
npm run build
```

Hasil Worker berada di `dist/server/index.js`, dengan manifest dan migrasi di `dist/`. Jalankan melalui server pengembangan atau hosting agar modul aplikasi termuat dengan benar; membuka `index.html` langsung sebagai berkas lokal tidak mengikuti alur pemuatan proyek.

## Kontrol saat bermain

| Tombol | Tindakan |
| --- | --- |
| `W A S D` atau tombol panah | Menggerakkan pemain relatif terhadap kamera |
| `Shift` ditahan | Sprint |
| `E` ditahan | Kontrol rapat untuk membawa atau menerima bola |
| `J` | Mengoper ke rekan; bantuan visual menunjukkan target |
| `Space` atau `K` ditahan, lalu dilepas | Mengisi kekuatan dan menembak |
| `Q` | Mengganti pemain lapangan; mengganti penyerang pada mode latihan |
| `F` | Standing tackle pada mode pertandingan |
| `R` | Pertandingan baru pada mode 5v5; ulang percobaan pada mode latihan |
| `C` | Mengganti kamera |
| `V` | Membuka replay gol terakhir jika tersedia |
| `H` | Membuka bantuan; tutup dengan `Esc` atau tombol Tutup |
| `Esc` | Jeda atau melanjutkan |

Saat menyerang, cari ruang untuk menerima bola sebelum sprint atau menembak. Saat bertahan, gunakan `Q` untuk memilih pemain yang dapat mendekati bola, kemudian lakukan tackle dari jarak yang terjangkau. Kiper tetap dikendalikan AI.

## Replay gol

Setelah gol, perekam menyimpan tambahan 0,75 detik gerak bola sebelum membuka replay otomatis. Pengaturan **Replay otomatis** dapat dimatikan; klip gol terakhir tetap tersedia melalui `V` atau tombol Replay. Replay mendukung gol kedua tim, dengan kamera Gawang dan Samping yang mengikuti ujung lapangan tempat gol terjadi. Kamera **Pemain** mengikuti pemain yang melakukan sentuhan sebelum gol, termasuk pemain lawan.

Perekam menyimpan maksimal tujuh detik snapshot pada 30 sampel per detik dan mengambil klip hingga 6,5 detik terakhir. Gol yang terjadi segera setelah kickoff atau awal percobaan dapat menghasilkan klip lebih pendek. Posisi, kecepatan, fase langkah, tumpuan kaki, kemiringan badan, dan kejadian kontak direkam agar pose dapat dipulihkan ketika timeline dimundurkan. Data kontak hanya diinterpolasi di dalam kejadian yang sama; replay tidak memunculkan sentuhan sebelum frame rekamannya atau menghubungkan posisi melintasi restart. Rekaman berada di memori sesi browser dan belum dapat diekspor sebagai video.

Tombol **Sentuhan** menjeda tepat pada frame pertama yang tersedia untuk tembakan terakhir pencetak gol sebelum gol, dengan umpan sebagai fallback bila tidak ada tembakan yang terekam. Penanda biru pada timeline menunjukkan frame ini, sedangkan penanda jingga menunjukkan gol. Tombol dinonaktifkan jika awal sentuhan tidak berada di dalam klip; kejadian yang hilang tidak direkonstruksi.

Simulasi live berhenti selama replay. Memutar, mengulang, atau menggeser rekaman tidak menambah gol, mengurangi waktu pertandingan, atau menghitung ulang statistik. Keluar dari replay otomatis melanjutkan kickoff berikutnya pada mode 5v5, atau memulai percobaan berikutnya pada mode latihan. Jika waktu pertandingan sudah habis, keluar dari replay menuju hasil akhir. Replay yang dibuka manual mengembalikan state live sebelumnya; pertandingan yang sudah selesai tetap berada pada hasil akhir.

| Tombol atau kontrol | Tindakan |
| --- | --- |
| `Space` | Jeda atau putar replay |
| Panah kiri/kanan, saat fokus di area game | Mundur atau maju 0,25 detik dan jeda pada posisi baru |
| Penggeser timeline | Memilih waktu tertentu dalam klip |
| Tombol `1 frame` | Maju satu sampel rekaman, yaitu 1/30 detik |
| Tombol Sentuhan | Jeda pada frame kontak yang terekam dan pilih kamera Pemain |
| `R` atau Ulangi | Memutar klip dari awal; tidak mereset pertandingan selama replay |
| `C` | Berpindah sudut kamera replay |
| Pilihan `0,25×`, `0,5×`, `1×` | Mengatur kecepatan pemutaran; replay mulai pada 0,5× |
| `Esc` atau tombol Lanjut | Keluar dari replay |

Replay yang selesai tetap berada pada frame terakhir agar dapat diperiksa atau diputar lagi. Kontrol umpan, tembakan, dan tackle tidak menjalankan aksi pertandingan selama replay.

## Struktur kode

| Modul | Tanggung jawab |
| --- | --- |
| `src/main.js` | Input, antarmuka dua mode, inspeksi pemain, preferensi, FPS, radar, hasil akhir, serta loop aplikasi |
| `src/renderer.js` | Scene Three.js, kamera, roster visual dinamis, pencahayaan, bola, dan label |
| `src/lighting.js` | Preset Siang/Senja/Malam dan peta langit serta lingkungan prosedural |
| `src/match-simulation.js` | Pertandingan 5v5, AI kedua tim, skor, jam aktif, tackle, restart, dan statistik tim |
| `src/simulation.js` | Simulasi latihan empat pemain dan tiga preset posisi awal |
| `src/player-motion.js` | State gerak bersama, tumpuan telapak, kemiringan badan, pemulihan keseimbangan, dan kejadian kontak fisik |
| `src/replay.js` | Buffer snapshot terbatas, metadata pertandingan, interpolasi, pemutaran, dan seek |
| `src/session.js` | Batas live/replay, perekaman setelah gol, kickoff berikutnya, dan reset sesuai mode |
| `src/footballer.js` | Model manusia prosedural, IK kaki, persiapan tendangan, serta pose kontak dan pemulihan |
| `src/player-materials.js` | Tekstur jersey, kulit, dan sepatu deterministik yang dibagi dengan reference counting |
| `src/stadium.js` | Geometri lapangan sesuai ukuran aktif, gawang, net, tribun, serta lingkungan |
| `src/turf-materials.js` | Atlas warna rumput dan peta bump/roughness mikropermukaan |
| `src/style.css`, `src/replay.css`, `src/match.css`, `src/visuals.css` | Gaya antarmuka dua mode, hasil pertandingan, kontrol rapat, replay, serta inspeksi pemain |
| `tests/simulation.test.js` | Perilaku inti simulasi latihan |
| `tests/match.test.js` | Roster, AI, tackle, gol kedua tim, restart, jam, dan hasil pertandingan |
| `tests/replay.test.js` | Isolasi snapshot, batas buffer, interpolasi, seek, dan kontrol pemutaran |
| `tests/session.test.js`, `tests/match-session.test.js` | Pergantian live/replay, statistik, reset, kickoff, dan akhir pertandingan |
| `tests/animation.test.js` | Determinisme pose saat rewind, isolasi state, dan transform sendi tanpa GPU |
| `tests/player-motion.test.js` | Tumpuan kaki, lean, batas kontak, pemulihan, dan kesinambungan state gerak |
| `tests/motion-session.test.js` | Kontak pada gol nyata, shortcut replay, pembekuan live state, dan pembersihan kontak setelah restart |
| `tests/render-scene.test.js` | Lifecycle roster/resource, ukuran lapangan/gawang, serta framing kamera melalui scene CPU |
| `tests/player-visuals.test.js` | Determinisme material, identitas tim, LOD/hysteresis, dan lifetime tekstur bersama |
| `tests/stadium-visuals.test.js` | Skala permukaan, posisi rumput, kualitas, pencahayaan stadion, serta disposal resource |
| `tests/lighting.test.js` | Determinisme peta lingkungan dan langit, warna linear, batas memori, serta arah sumber cahaya |

Dependensi utama tetap dipatok pada **Three.js 0.180.0** dan **Vite 6.3.6**. Kedua simulasi merupakan modul JavaScript mandiri yang dapat diuji tanpa browser.

```bash
npm test
```

Pengujian mencakup momentum, konsistensi langkah waktu, operan, first touch, kontrol rapat, tembakan, gol, benturan gawang, reset, dan kestabilan state. Regresi pertandingan memeriksa alur kedua tim serta kesinambungan skor dan jam. Regresi replay memeriksa isolasi snapshot dan memastikan pemutaran tidak mengubah simulasi live.

Tes animasi dan scene memakai antarmuka canvas/label minimal. `WebGLRenderer` diganti stub untuk memeriksa geometri, proyeksi kamera, kontak telapak/ujung sepatu, panjang tulang, serta pengelolaan objek dan resource ketika roster berubah 4 → 10 → 4. Kamera Pemain diperiksa untuk kedua tim, dalam orientasi landscape dan portrait. Tes material dan stadion memeriksa determinisme tekstur, color space, skala UV, jumlah instance, pergantian detail, serta lifetime resource. Tes tersebut tidak menjalankan browser, mengompilasi shader, merender pixel, atau mengukur FPS.

## Batasan dan status pemeriksaan visual

Realisme merupakan arah pengembangan. Karakter saat ini menggunakan geometri dan animasi prosedural; belum memakai pemindaian manusia, motion capture, atau aset fotorealistis. Kontak kaki, gerak tubuh, dan keputusan AI masih berupa pendekatan yang perlu dikalibrasikan melalui permainan langsung.

Pengujian otomatis berjalan pada **CPU, tanpa render GPU**. Pada pemeriksaan pratinjau v0.4, halaman berhasil dimuat melalui browser cloud, tetapi konteks WebGL tidak dapat dibuat karena renderer grafis lingkungan tersebut berstatus Disabled. Pesan kegagalan grafis aplikasi tampil sebagaimana mestinya. Kualitas tampilan 3D, rasa kontrol melalui browser, serta FPS perlu dinilai pada perangkat sasaran. Lulus pengujian otomatis tidak membuktikan performa GPU atau kualitas visual pada semua perangkat; indikator FPS disediakan untuk menilai frame pada perangkat yang sedang dipakai.

Pada **v0.5**, pemeriksaan langsung melalui Chrome yang terhubung berhasil menampilkan scene 3D, tampilan dekat pemain, pergantian Siang/Senja/Malam, serta kualitas Tinggi/Sedang/Ringan. Inspeksi pemain diperiksa pada viewport desktop dan 390 × 844, termasuk kiper tim lawan. Pengaturan tetap sinkron, indikator FPS memperbarui angka, dan tombol Mulai pertandingan dari inspeksi membuka pertandingan dengan jam berjalan. Log browser yang diperiksa tidak melaporkan error atau warning. Pemeriksaan ini merupakan smoke test pada satu lingkungan browser, bukan benchmark perangkat atau penilaian menyeluruh kualitas animasi.

Fisika memakai sistem **hybrid khusus proyek** yang menggabungkan simulasi bola dan bantuan kontrol; **Rapier belum digunakan**. Belum tersedia offside, pelanggaran, kartu, penalti, pergantian pemain, pertandingan penuh 11 lawan 11, multiplayer, atau kompetisi. Versi v0.5 memperbaiki presentasi visual di atas sistem gerak, kontak, dan alur pertandingan 5v5 yang sudah ada.
