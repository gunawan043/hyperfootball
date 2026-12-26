# Hyperfootball — Roadmap Pengembangan Terpadu
**Ditetapkan:** 26 Desember 2026  
**Sumber kebenaran:** `main` di [gunawan043/hyperfootball](https://github.com/gunawan043/hyperfootball).  
**Model kerja:** satu PM / satu backlog / satu branch rilis. Kontribusi tim hanya diterima setelah review, integrasi, CI, dan verifikasi sesuai fitur.

## 0. Kondisi aktual (baseline yang diverifikasi)

- Game 3D **5v5** sudah memiliki latihan, pertandingan, fisika bola hibrida, kontrol, replay, AI, atribut orisinal 1–99, susunan skuad, serta Worker/D1 untuk API-Football. Identitas klub nyata **tidak** otomatis berarti rating atau wajah asli tersedia.
- **GAME-01** (pemilihan umpan berisiko intersepsi) dan **GAME-02** (posisi dukungan, press terkoordinasi, screening) sudah tergabung di `main` melalui PR #6, merge `8cccd446`.
- **CI main** setelah integrasi: **237/237 tes dan build berhasil** pada run [51931367687](https://github.com/gunawan043/hyperfootball/actions/runs/51931367687). Status berikutnya juga hijau; angka 237 berasal dari bukti run tersebut.
- **DATA-02 PR #3** adalah modul referensi terpisah, **belum digabung**. Source utama sudah punya alur D1, sehingga modul JSON/cache tidak boleh mengganti arsitektur Worker tanpa kajian kompatibilitas.
- **VISUAL-01 PR #5** berupa harness validasi, **belum diterima** sebagai model atlet v2. Run [51930687046](https://github.com/gunawan043/hyperfootball/actions/runs/51930687046) gagal pada skenario WebGL kualitas tinggi / 22 pemain (hasil melaporkan 10 pemain); hasil kinerja SwiftShader bukan tolok ukur perangkat pengguna.
- **Belum diverifikasi:** API-Football live dengan secret server, roster aktual sesuai tanggal, tampilan WebGL perangkat sasaran untuk model v2, deployment game dari commit terbaru.
- **Bukan bagian fitur yang sudah ada:** 11v11, offside/pelanggaran lengkap, wajah tokoh asli berlisensi, multiplayer.

## Prinsip prioritas dan syarat rilis

1. **Playable before spectacle:** tidak boleh merusak kickoff, gerakan, kendali umpan, gol, replay, atau opsi latihan.
2. **Satu data pemain:** ID stabil, keanggotaan klub terpisah dari profil; rating tak terverifikasi harus bertanda `unrated`, bukan angka resmi palsu.
3. **Satu sumber kode:** perubahan disimpan di repository, bukan ZIP aplikasi paralel.
4. **Bukti terpisah:** tes CPU, build, browser WebGL, live API, dan deployment masing-masing diverifikasi; satu bukti tidak menggantikan yang lain.
5. **Perubahan bertahap:** rilis kecil yang berfungsi dapat diterbitkan tanpa menunggu fitur besar, setelah melewati seluruh gate untuk perubahan itu.

## Gelombang A — Stabilkan dan siapkan rilis utama (P0)

**A1 — Validasi GAME-02 di browser**
- Tinjau diffs hasil merge; skenario nyata: dukungan ruang, dua presser, umpan manual, penjaga gawang, restart, pergantian pemain, replay.
- Bandingkan tempo dan konsistensi 30/60 fps simulasi tanpa mengklaim benchmark hardware.
- **Selesai jika:** CI hijau; playtest WebGL mencakup mode pertandingan/latihan dan kendali umpan; tak ada regresi kritis.

**A2 — Rantai publikasi**
- Audit `scripts/build-site.mjs`, `.openai/hosting.json`, migrasi D1, sumber secret, jalur deploy; rahasia tak pernah masuk Git.
- Pastikan deployment staging dari commit yang jelas, cek /api/squads dan game WebGL, lalu verifikasi versi di produksi jika dipublikasikan.
- **Selesai jika:** commit yang berjalan diketahui dan smoke test pascarilis lulus; tanpa akses penerbitan, tandai `blocked`, jangan klaim live.

**A3 — Review hasil tim yang tertinggal**
- Tutup PR duplikat/sudah digantikan hanya setelah mencatat keputusan; pertahankan PR referensi jika diperlukan.
- **Selesai jika:** setiap PR punya status: integrated / reference / blocked / rejected beserta bukti.

## Gelombang B — Klub dan pemain sungguhan (P1; target v0.8.x)

**B1 — DATA-02 kompatibilitas**
- Bandingkan PR #3 dengan `worker/roster-service.js`, `src/roster.js`, dan D1: pemetaan ID, cache 7 hari, transfer bertahap, tanggapan error, batas kuota.
- Ambil **tes/fitur yang belum ada saja**; jangan membawa penyimpanan JSON atau scheduler single-process sebagai pengganti Worker/D1.
- **Selesai jika:** tes integrasi dan build lulus, transfer tidak menghilangkan profil, tidak ada duplikasi anggota dan tidak ada API key bocor.

**B2 — Pengaktifan API-Football secara aman**
- Secret `API_FOOTBALL_KEY` server-side dan konfigurasi klub disediakan oleh pemilik deployment; tanpa secret, pertahankan indikator `belum terhubung`.
- Verifikasi satu klub (Al Nassr), identitas pemain, tanggal pengambilan, fallback, cache, kuota dan validasi daftar klub. Perluasan klub dilakukan setelah satu alur nyata terbukti.
- **Selesai jika:** respons penyedia nyata dan timestamp sumber diketahui, tidak mengarang rating resmi.

**B3 — Pengalaman susunan skuad**
- Pemilihan 5 pemain, cadangan, pencarian klub/pemain, status `unrated`, sumber data, penyimpanan susunan, penanganan konflik dan transfer.
- **Selesai jika:** pengguna bisa memilih dua klub berbeda, memulai pertandingan, lalu replay tetap menggunakan snapshot pemain yang dipilih.

## Gelombang C — Gameplay lebih cerdas (P1; target v0.9)

**C1 — AI menyerang:** timing lari, dukungan pendek, crossing/tembakan sesuai peluang, ruang dan stamina.
**C2 — AI bertahan:** koordinasi presser, blok tengah, pergantian penjagaan, pemulihan formasi; hindari semua pemain mengejar bola.
**C3 — Kalibrasi rasa bermain:** akselerasi, first touch, perputaran, shooting, bobot bola dan tingkat kesulitan.
- **Selesai jika:** skenario deterministik lolos tes, umpan manual tetap stabil, hasil playtest menunjukkan peningkatan nyata tanpa merusak replay.

## Gelombang D — Grafis & animasi (P1 setelah gate; target v0.9)

**D1 — Selesaikan VISUAL-01**
- Perbaiki harness WebGL agar pengukuran 1/4/10/22 **benar-benar memakai jumlah yang diminta**; kumpulkan bukti screenshot depan/samping/belakang dan frame/segitiga/draw call.
- Bandingkan kualitas tinggi dan ringan dalam kondisi sebanding; pisahkan kegagalan alat benchmark dari batas kinerja model.
- **Selesai jika:** harness lulus dan hasil diperiksa; belum otomatis berarti model atlet v2 diterima.

**D2 — Atlet orisinal v2**
- Proporsi, sendi, siluet kepala, 3 varian kepala/rambut orisinal, kontak kaki dan gerak tubuh.
- Jangan memakai wajah pemain asli tanpa jalur hak/izin aset yang jelas.
- **Selesai jika:** pose lari, belok, tendang, receive, keeper, LOD, serta kualitas rendah diuji WebGL tanpa regresi permainan.

**D3 — Polishing stadion dan presentasi**
- Pencahayaan, material kulit/jersey/rumput, kamera siaran, HUD, optimasi draw call.
- **Selesai jika:** tes scene dan playtest di perangkat sasaran, FPS dicatat bersama konfigurasi perangkat.

## Gelombang E — Perluasan ke simulasi sepak bola penuh (P2; setelah 5v5 stabil)

- **E1:** desain aturan kompetisi dan transisi 5v5 ke ukuran skuad lebih besar (arsitektur formation/lineups).
- **E2:** eksperimen 11v11, pergantian pemain, offside, pelanggaran, kartu, penalti, dan pertandingan panjang secara terukur.
- **E3:** taktik dan mode turnamen/karier, UI serta penyimpanan.
- **E4:** multiplayer hanya setelah determinisme, sinkronisasi state dan biaya server ditinjau.
- **Tidak ada komitmen tanggal atau klaim siap produksi** sebelum prototipe dan benchmark memenuhi gate.

## Urutan eksekusi berikutnya

| Urutan | Pekerjaan | Status awal | Bukti wajib |
| --- | --- | --- | --- |
| 1 | A1 — smoke test browser GAME-02 | **next** | kendali, pressing, replay, WebGL |
| 2 | A2 — audit deploy/staging | **next** | endpoint + commit produksi |
| 3 | B1 — delta DATA-02 | **next** | diff kompatibilitas + tes |
| 4 | D1 — perbaiki harness VISUAL-01 | **blocked by failing WebGL diagnostic** | 8 skenario sah + capture |
| 5 | B2 — API-Football live | **blocked by secret/deploy config** | respons sumber asli, tanpa ekspos key |
| 6 | B3/C1/C2/D2 | **planned** | tes, playtest, QA |
| 7 | E1–E4 | **future research** | kelayakan & prototipe |

## Definisi 'Selesai' untuk tiap fitur

- Kode dan tes berada pada `main` atau release branch yang ditinjau, tanpa overwrite kontribusi lain.
- `npm ci`, `npm test`, `npm run build` hijau pada **commit hasil integrasi**.
- Uji browser/WebGL untuk perubahan visual atau kontrol, dan uji API live untuk klaim data aktual.
- Catatan risiko, sumber data, dan migrasi diperbarui.
- **Status rilis situs terpisah dari status merge GitHub**: tulis `deployed` hanya dengan bukti deployment.

## Kebijakan pelaporan

Laporan PM cukup menunjukkan **sudah merged**, **sudah tested**, **sudah browser-verified**, **sudah deployed**, atau **blocked**, masing-masing dengan referensi commit/run; hindari menyebut modul mandiri sebagai versi game yang sudah terbit.
