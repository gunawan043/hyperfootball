# API-Football Free tier — rencana kuota Hyperfootball

Status: diterapkan di lapisan **Worker API-Football**, bukan browser. Sistem
roster nyata 11v11 menggunakan data cache D1 bersama untuk semua pemain game.

## Fakta paket penyedia

- Free: **100 request per hari dan 10 request per menit**, batas harian
  direset setiap **00.00 UTC** (08.00 WITA).
- Endpoint `/players/squads?team=ID` mengembalikan skuad terkini satu klub
  per request dan direkomendasikan pembaruan sekitar **1 kali per minggu**.
  Ini mencakup ID, nama, usia/nomor yang tersedia, posisi umum, dan rujukan
  foto menurut respons penyedia. Game sengaja tidak menerbitkan wajah atau
  model atlet palsu dari data tersebut.
- `/teams?id=ID` menyediakan metadata klub terverifikasi, tetapi tambahan
  seperti negara hanya diaktifkan bila
  `FOOTBALL_ENRICH_TEAM_METADATA=1` dan disimpan selama **30 hari**.
- Statistik musim `/players?team=ID&season=YYYY` membutuhkan pagination
  (umumnya 20 pemain/halaman) dan memiliki batas halaman lebih ketat pada
  paket Free. Tidak boleh mengklaim statistik lengkap untuk semua klub,
  semua pemain, semua liga, atau seluruh musim tanpa izin/provider data.
- Profil hasil pertandingan tidak setara dengan **overall/OVR** atau
  atribut gameplay berlisensi. OVR dan atribut yang tidak dinilai tetap
  kosong, tidak diisi dengan angka asal.

Rujukan:
- https://www.api-football.com/pricing
- https://www.api-football.com/documentation_v3
- https://www.api-football.com/news/post/how-ratelimit-works
- https://www.api-football.com/news/post/how-to-get-all-data-from-a-league-with-api-football

## Pemantauan pemakaian pada layar 11v11 dan 5v5

- `/full-match-lab.html?mode=real` menampilkan ringkasan
  `GET /api/roster-status` di panel API. Tombol pemeriksaan
  manual tidak memanggil penyedia dan tidak mengubah cache.
- `/?practice=5v5` menunjukkan ringkasan yang sama setelah
  mencoba memuat klub. Cache roster tetap digunakan dan game
  dapat bermain dengan tim demo saat provider tidak siap.
- `workerRequestsToday` adalah **jumlah reservasi outbound Worker**,
  bukan sisa kuota akun API-Football; penghitungan ini tidak bisa
  mendeteksi aplikasi lain yang memakai kunci sama.
- Kuota internal habis, batas per menit sementara, atau sinyal
  `providerNearLimit` menghasilkan pesan berbeda. Status
  `liveVerified:false` tetap berarti autentikasi penyedia tidak
  diuji oleh endpoint status.
- Respons lama tanpa field `quota`, field yang tidak konsisten,
  atau database yang tidak terhubung menampilkan informasi
  `belum tersedia`, **bukan** 100 request gratis yang diduga tersisa.
  Manual refresh hanya memperbarui tampilan.

## Batas internal baru, lebih aman daripada paket Free

| Batas | Provider Free | Hyperfootball Worker |
| --- | ---: | ---: |
| Request/hari UTC | 100 | **80 maksimal** |
| Request/menit UTC | 10 | **8 maksimal** |
| Cadangan untuk pemakaian di luar game | — | **20/hari, 2/menit** |
| Masa cache skuad | Rekomendasi 7 hari | **7 hari** |
| Masa cache negara klub (opsional) | — | **30 hari** |

Semua request provider (termasuk request gagal dan respons HTTP 429)
memerlukan **reservasi atomik** pada D1 sebelum dieksekusi. Satu game
dibuka seratus kali tidak memerlukan seratus request upstream.
Perhitungan memakai baris dengan key `quota:api-football:day:YYYY-MM-DD`
dan `quota:api-football:minute:...` dalam tabel D1 `roster_cache` yang
sudah ada. Tidak perlu migrasi DB tambahan.

Jika header penyedia `x-ratelimit-requests-remaining` menunjukkan
**20 atau lebih sedikit** tersisa, Worker menahan pemanggilan baru sampai
hari UTC berikutnya. Batas ini bersifat konservatif; **tidak bisa menjamin
jumlah total dari akses API lain yang menggunakan key yang sama** atau
request sudah berjalan paralel. Pengelola sebaiknya memakai key hanya dari
Worker jika memungkinkan.

`GET /api/roster-status` menampilkan `quota` berupa jumlah reservasi
Worker hari ini, sisa anggaran Worker, batas per menit, indikasi provider
hampir habis menurut respons terakhir, serta waktu reset UTC. Endpoint
status ini **hanya membaca D1 dan tidak menghabiskan request**.
`liveVerified:false` tetap berarti status tidak menguji autentikasi
langsung.

## Pengumpulan statistik pemain sesuai permintaan

Untuk data pertandingan, `/players/squads` tetap pilihan utama (1 request
per klub/7 hari). Statistik musim dapat dilihat secara **opsional** melalui
`GET /api/player-stats?team=ID&page=1..3` setelah pengelola memasang:

```env
FOOTBALL_ENRICH_PLAYER_STATS=1
FOOTBALL_STATS_SEASON=2024
```

Musim tersebut adalah contoh konfigurasi, bukan janji bahwa seluruh
musim tersedia bagi paket Free. ID klub dibatasi `FOOTBALL_TEAM_IDS`
di server. Browser tidak boleh memilih musim atau URL provider sendiri.
Tiap halaman di-cache 7 hari pada key D1 berbeda, memakai lease dan
anggaran global quota yang sama; request baru **hanya dibuat ketika
pengguna menekan tombol statistik**. Halaman pertama menampilkan
`paging.total`, tetapi Free membatasi pengambilan sampai halaman 3
(20 pemain per halaman); jika lebih banyak, UI menjelaskan bahwa
statistik belum lengkap.

Klaim data dibatasi pada musim, klub, kompetisi, menit bermain, jumlah
penampilan, gol, assist dan kartu yang dikembalikan provider.
Penilaian performa `games.rating` **tidak dijadikan OVR** atau
atribut gameplay. Player ID diformat dengan namespace yang sama
dengan skuad, tetapi statistik musim historis tidak otomatis mengubah
keanggotaan skuad terkini atau transfer/karier.

## Profil klub yang diperoleh dalam request yang sama

Ketika `FOOTBALL_ENRICH_TEAM_METADATA=1`, respons `/teams?id`
berisi lebih dari negara klub. Hyperfootball mengambil tahun
pendirian dan metadata stadion (nama, kota, kapasitas, permukaan)
jika tersedia dan valid. Data disimpan di `team-meta:ID` selama
30 hari, tanpa request tambahan untuk setiap field; UI 11v11
dan 5v5 menampilkan data tersebut langsung dari cache skuad
yang digabungkan.

Jika suatu field tidak dilaporkan oleh provider, tampilkan sebagai
tidak tersedia — **jangan membuat nilai karangan**. Metadata yang
gagal diperbarui tetap memakai nilai terakhir dengan penanda
kedaluwarsa. Cache country-only sebelumnya memerlukan jadwal
refresh normal agar field baru terisi.

## Contoh biaya sumber untuk klub yang sudah dipilih

| Klub terkonfigurasi | Data skuad pertama/refresh 7 hari | Negara klub jika opsional (30 hari) | Dibuka 100x oleh pemain game |
| --- | ---: | ---: | ---: |
| 2 klub | 2 request | 2 request | 0 request tambahan selama cache valid |
| 8 klub | 8 request | 8 request | 0 request tambahan selama cache valid |

Jika 8 skuad dimuat sekaligus, limit 8/menit mungkin menunda pengayaan
metadata opsional hingga request berikutnya setelah backoff. Cache skuad
yang sudah tersedia tetap aman. Pembaruan tidak melakukan polling tiap
detik atau setiap pemain mencetak gol.

## Prioritas data

1. **Wajib sebelum laga 11v11:** dua klub nyata yang berbeda, masing-masing
   minimal 11 pemain dengan penjaga gawang; identitas dan tanggal sumber
   dibaca dari cache `/players/squads`.
2. **Opsional dan jarang:** negara klub via `/teams?id`; aktifkan
   `FOOTBALL_ENRICH_TEAM_METADATA=1` hanya bila diperlukan.
3. **Backlog, belum diklaim sebagai fitur live:** kolektor bertahap
   statistik musim/transfer/fixture berbasis D1, kontrol halaman dan
   tanggal pembaruan; foto/model sesuai hak penggunaan.
4. **Batas jangkauan sekarang:** `FOOTBALL_TEAM_IDS` menerima maksimal
   **8 klub** sebagai allowlist server. Mengumpulkan seluruh klub dunia
   akan membutuhkan sistem indeks dan penjadwalan koleksi berbeda.
   Jangan menjanjikan semua data klub/pemain dunia lengkap dengan paket
   gratis; data historis dan halaman tambahan memang dibatasi penyedia.

## Penerapan dan QA

Tes SQLite deterministik memeriksa batas 8/menit, 80/hari, reset
00.00 UTC, reservasi bersamaan, respons provider hampir habis,
pengulangan pembukaan layar dengan 0 request tambahan, dan metadata
opsional. Jalankan `npm test`, `npm run build` serta Browser Smoke
sebelum merge. Pengujian mock bukan pengganti verifikasi secret baru
di hosting, dan tidak ada kredensial yang disimpan pada repository.
