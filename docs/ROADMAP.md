# Hyperfootball — Roadmap Pengembangan Terpadu

## Pembaruan arah 27 Desember 2026 — Fase B/API dilanjutkan

Instruksi terbaru dari pemilik proyek **mengakhiri penundaan pengembangan Fase B** setelah progres Fair Play; catatan historis di bawah tentang API ditahan mencerminkan keputusan 26 Desember dan tidak berlaku sebagai prioritas terkini. Pekerjaan implementasi DATA-03 pada [PR #48](https://github.com/gunawan043/hyperfootball/pull/48) menghubungkan lapisan backend D1/Worker yang aman dengan data skuad asli di 5v5 serta laga persahabatan 11v11, meliputi metadata negara dan usia pemain jika tersedia.

**Batas aktif:** tanpa server secret `API_FOOTBALL_KEY` dan verifikasi deployment, data resmi live **belum dapat diklaim aktif**. Karier/kompetisi 11v11 belum dimigrasikan ke roster live; tata kelola transfer, kontrak, scouting dan OVR berizin tetap backlog. Fase D masih ditunda sampai aset pemain/data yang sah siap; E4 online networking belum tersedia.

---



## Prioritas baru — Fase E, Fase D ditunda (26 Desember 2026)

Atas arahan pemilik proyek: **Fase D (grafis/model pemain) ditunda sampai kebutuhan dari data API asli tersedia**; aktivasi API B2 juga ditunda. Fokus aktif sekarang adalah **Fase E**. Modul eksperimental E1–E4 dan tautan browser LAB dijelaskan secara terpisah di [PHASE_E.md](PHASE_E.md).

- **E1 fondasi:** kontrak 11 pemain per tim (formasi 4-3-3, 4-4-2, 4-2-3-1, 4-2-2-2, 3-5-2), lapangan 105×68m, identitas unik.
- **E2 prototipe:** 22 pemain, fixed-step, offside, pelanggaran, kartu, penalti, pergantian 5/3, dua babak dan uji keyboard lokal. Masih butuh kalibrasi penuh.
- **E3 prototipe:** liga/piala, mini karier dan penyimpanan lokal. Tidak ada data resmi.
- **E4 riset:** protokol input lockstep dan pemeriksaan desinkronisasi. **Belum ada multiplayer online.**

**Pembaruan 27 Desember 2026 (telah digabung):** [PR #31](https://github.com/gunawan043/hyperfootball/pull/31) memperbaiki restart 11v11 dan pengecualian offside langsung; [PR #32](https://github.com/gunawan043/hyperfootball/pull/32) mengikat laga pada jadwal liga/karier dengan kandang-tandang yang benar; [PR #33](https://github.com/gunawan043/hyperfootball/pull/33) menghubungkan journal dua manusia ke mesin 11v11 secara deterministik (offline, **bukan jaringan**); [PR #34](https://github.com/gunawan043/hyperfootball/pull/34) memperkuat simpan/muat karier dan migrasi liga lama. Keempat PR lolos tes/build/browser branch masing-masing. Rincian acceptance dan backlog tetap di [PHASE_E.md](PHASE_E.md).

**Pembaruan E2 — 27 Desember 2026:** [PR #36](https://github.com/gunawan043/hyperfootball/pull/36) menyelesaikan subset kiper menguasai bola dengan tangan, distribusi dan hukuman sepak pojok setelah delapan detik; [PR #37](https://github.com/gunawan043/hyperfootball/pull/37) menambahkan keputusan *advantage* terbatas dan recall pelanggaran; [PR #38](https://github.com/gunawan043/hyperfootball/pull/38) memperbaiki gol langsung dan pelanggaran sentuhan kedua dari restart. Ketiga PR telah lulus tes unit/build/browser branch masing-masing dan digabung ke `main`; hitungan PR #38 **366/366 tes**. Pengujian ulang sesudah merge ke `main` dan deployment publik diverifikasi secara terpisah.

**Pembaruan E2 lanjutan:** [PR #40](https://github.com/gunawan043/hyperfootball/pull/40) menambahkan pembedaan back-pass ke kiper, throw-in rekan sendiri dan keputusan handball yang diamati (376/376 tes). [PR #41](https://github.com/gunawan043/hyperfootball/pull/41) menambahkan jam 45+/90+ dan minimum tambahan waktu wasit terpisah tiap babak (383/383 tes). Keduanya sudah diuji dengan build dan browser/WebGL pada branch, kemudian digabung ke `main`. Deteksi tangan berbasis tumbukan 3D dan penghitungan waktu cedera otomatis belum ada.

**Fokus E berikutnya:** penyempurnaan wasit 11v11 (offside aktif, deflection, handball/back-pass, prosedur set piece, advantage dengan penundaan kartu, injury time dan extra time), AI 22 pemain dan integrasi adu penalti; karier lengkap dan server multiplayer online diprioritaskan setelah E2 stabil. Grafis Fase D dan aktivasi API tetap ditahan.

Hasil D1 benchmark yang sebelumnya sudah terintegrasi tidak dihapus, tetapi pengembangan D2/D3 tetap **ditahan**. Eksperimen 11v11 menggunakan arena 2D terpisah supaya tidak membuat perubahan visual fase D sebelum API siap. **Status akhir tiap tahap bergantung pada CI, browser dan pengujian nyata; seluruh Fase E belum dapat diklaim selesai.**


**Ditetapkan:** 26 Desember 2026  
**Sumber kebenaran:** `main` di [gunawan043/hyperfootball](https://github.com/gunawan043/hyperfootball).  
**Model kerja:** satu PM / satu backlog / satu branch rilis. Kontribusi tim hanya diterima setelah review, integrasi, CI, dan verifikasi sesuai fitur.

## Milestone lokal dua pemain — terintegrasi (PR #24, 26 Desember 2026)

- Pilihan mode manusia **1 Pemain vs CPU** atau **2 Pemain Lokal** hadir sebelum pertandingan 5v5. Single Player tetap default.
- **P1:** WASD, J umpan, K/Spasi tembakan, Q ganti, F tekel, E kontrol rapat, Shift kiri sprint. **P2:** panah, U umpan, I tembakan, O ganti, P tekel, L kontrol rapat, Shift kanan sprint.
- Kedua pemain mengendalikan atlet yang berbeda dan tidak boleh mengambil alih pemain tim lawan. Marker Team Management dan panel cadangan tetap sesuai mode.
- AI tetap mengendalikan atlet lain; pemain manusia tidak diintervensi AI. Replay menyimpan pemain aktif kedua belah pihak secara deterministik.
- **Hasil verifikasi PR:** 293/293 tes dan build lulus, browser/WebGL smoke lulus, termasuk kontrol Pemain 2 dan jeda/reset. [Run CI](https://github.com/gunawan043/hyperfootball/actions/runs/51962381373) / [run browser](https://github.com/gunawan043/hyperfootball/actions/runs/51962381391).
- **Batasan belum selesai:** multiplayer daring, gamepad dua pemain saat pertandingan, pengujian ergonomi keyboard fisik bersamaan, serta FPS/pengukuran GPU riil. Jumlah atlet tetap 5v5 (bukan 11v11).

## Keputusan UI berdasarkan mode (terbaru, 26 Desember 2026)

- **Single Player / 1 pemain manusia vs CPU:** Team Management menampilkan **satu editor tim** milik pemain. Tim CPU tetap dipilih/disiapkan untuk laga tanpa perlu editor kedua pada layar.
- **Local Multiplayer / 2 pemain manusia:** Team Management menampilkan **dua editor tim sekaligus** di satu layar, masing-masing untuk pemain yang bersangkutan. Dua pengaturan independen, bukan satu editor bergantian.
- Untuk setiap editor, **inti hanya marker lapangan dan cadangan saja di panel kanan**, tidak menduplikasi inti. Keyboard/mouse tetap input utama PC; controller opsional.
- **Status terintegrasi per 26 Desember 2026:** PR #22 sudah mengaktifkan satu editor Single Player, PR #23 menyesuaikan viewport, dan **PR #24 (`893bfe31`) menambahkan multiplayer lokal dua manusia yang playable dengan satu keyboard**, dua editor tim, dua jalur gerak/umpan/tembakan/pergantian pemain, HUD terpisah, serta snapshot replay yang teruji. **Belum ada multiplayer online atau gameplay dua gamepad independen.**
- **Kriteria penerimaan:** pilihan mode eksplisit, 1 manusia → 1 editor, 2 manusia → 2 editor, input/pengaturan terisolasi per pemain, keyboard tidak hilang, pergantian/role/replay tetap aman, browser dan test deterministik lulus. Jaga keduanya tetap konsisten dengan simulasi pertandingan 5v5 (5 atlet per tim `!=` 5 manusia).

Referensi keputusan utama: [CONSOLE_UI_BENCHMARK.md](design/CONSOLE_UI_BENCHMARK.md) dan [CLUB_FORMATION_UX.md](design/CLUB_FORMATION_UX.md). Riwayat B0.3/B0.4b di bawah menjelaskan implementasi **saat itu**, bukan mandat layout single-player terbaru.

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

**Prinsip produk:** pemilihan klub dan pengaturan pemain menggunakan pengalaman formasi visual sebagai fungsi utama, bukan hanya dropdown pemain. B0 ditetapkan sebagai standar sebelum menerima implementasi fitur B1–B3.

**B0 — Standar interaksi klub, formasi & manajemen tim ala FIFA/PES (wajib sebelum B1–B3)**
- Rujukan gameplay/UI: FIFA/EA Sports FC dan PES/eFootball; desain Hyperfootball **orisinal**, tidak menyalin aset, tekstur, logo, atau antarmuka berhak cipta secara persis. Rincian dan gate di [`docs/design/CLUB_FORMATION_UX.md`](design/CLUB_FORMATION_UX.md).
- Pemilihan dua klub: liga/negara → klub → identitas klub dan warna seragam → preview XI/susunan, termasuk status live/demo, sumber, timestamp.
- Pengaturan tim: diagram lapangan sebagai antarmuka utama, nama/nomor/posisi/OVR pemain pada tiap titik, daftar cadangan di samping, pilih lalu tukar pemain, validasi penjaga gawang dan pemain duplikat, perubahan formasi serta peran secara terarah.
- **Target yang dapat dirilis sekarang:** visual *5v5* dengan posisi GK/CB/LM/RM/ST dan bentuk lapangan 1–1–2–1 (kiper dihitung). **4-2-2-2 dari gambar referensi adalah contoh 11v11**, bukan formasi valid untuk simulasi 5v5 saat ini.
- Rancang model posisi dan penyimpanan formasi yang dapat berkembang menuju 11v11 tanpa mengklaim mesin 11v11 telah siap. Jangan menyimpan angka OVR sintetis sebagai rating resmi.
- **Selesai jika:** pengguna dapat memilih klub, melihat pemain di diagram lapangan, menukar pemain inti/cadangan, meninjau OVR asli-terverifikasi atau `—`, menerapkan formasi 5v5, memulai laga, dan mengulang sesi tanpa perubahan susunan tak disengaja; tes dan browser Playwright mencakup alur itu.

**B0.3.2 — Iterasi fidelitas console management (terintegrasi 26 Desember 2026)**
- PR [#12](https://github.com/gunawan043/hyperfootball/pull/12): dua tim selalu tampil bersamaan, masing-masing formasi kiri dan **inti serta cadangan kanan**, identitas klub orisinal, pencarian klub independen per tim, cara memilih pengganti dari bench terlebih dahulu atau posisi terlebih dahulu, indikator posisi non-alami, kontrol keyboard.
- Tiga formasi **5v5 yang benar-benar memengaruhi simulasi**: 1–2–1, 2–1–1 dan 1–1–2. Disimpan pada snapshot tim, mengubah kickoff dan penempatan tanpa bola; mode 11v11/4-2-2-2 tetap **belum** tersedia.
- **Selesai untuk cakupan 5v5 ini:** [260 tes dan build](https://github.com/gunawan043/hyperfootball/actions/runs/51945006113) serta [tes browser WebGL](https://github.com/gunawan043/hyperfootball/actions/runs/51945006099) lulus. Belum ada deployment Site.
- **Sisa B0.4:** navigasi liga/negara berbasis metadata sumber nyata, penyempurnaan navigasi mobile ke roster samping, instruksi pemain dan peran bola mati yang dikaitkan ke aturan mesin sebelum dapat diberi status selesai.

**B0.4a — Navigasi kompetisi & mobile roster (diterima 26 Desember 2026)**
- [PR #13](https://github.com/gunawan043/hyperfootball/pull/13) merangkum filter negara/liga per tim, hanya dari metadata sumber yang ada. Data `players/squads` pada umumnya **tidak menyediakan liga**, sehingga UI tidak akan mengarang negara/liga bila kolom tersebut kosong. Katalog impor yang memiliki field eksplisit mempertahankannya.
- Tombol `Lapangan` dan `Daftar Pemain` membantu navigasi pada layar sempit tanpa melanggar kontrak **dua tim** dan **daftar di samping lapangan**.
- [266 tes CI lulus](https://github.com/gunawan043/hyperfootball/actions/runs/51948266941); [Chromium/WebGL2 lulus](https://github.com/gunawan043/hyperfootball/actions/runs/51948266940). Belum diterbitkan ke Site.
- **B0.4b pending:** instruksi individual pemain, aturan/peran set-piece yang sungguh diproses mesin, peningkatan UI mobile dan pengayaan katalog liga nyata dengan sumber provider yang sah.


**B0.4b (merged)** — [PR #14](https://github.com/gunawan043/hyperfootball/pull/14): koreksi sesuai mandat, **lima pemain inti hanya pada lapangan**, panel kanan **hanya pemain cadangan**, tetap **dua tim** bersamaan. Pemilihan pemain inti dari dua marker lapangan, pergantian dari cadangan, dan akses mobile diperbaiki. Instruksi individual 5v5 dan eksekutor sepak pojok/tendangan ke dalam terhubung ke simulator. [274 tes/build](https://github.com/gunawan043/hyperfootball/actions/runs/51953246008) dan [browser/WebGL](https://github.com/gunawan043/hyperfootball/actions/runs/51953245998) lulus. **11v11 dan Site deployment tidak termasuk.**

**B1 — DATA-02 kompatibilitas**
- Bandingkan PR #3 dengan `worker/roster-service.js`, `src/roster.js`, dan D1: pemetaan ID, cache 7 hari, transfer bertahap, tanggapan error, batas kuota.
- Ambil **tes/fitur yang belum ada saja**; jangan membawa penyimpanan JSON atau scheduler single-process sebagai pengganti Worker/D1.
- **Selesai jika:** tes integrasi dan build lulus, transfer tidak menghilangkan profil, tidak ada duplikasi anggota dan tidak ada API key bocor.

**B2 — Pengaktifan API-Football secara aman**
- Secret `API_FOOTBALL_KEY` server-side dan konfigurasi klub disediakan oleh pemilik deployment; tanpa secret, pertahankan indikator `belum terhubung`.
- Verifikasi satu klub (Al Nassr), identitas pemain, tanggal pengambilan, fallback, cache, kuota dan validasi daftar klub. Perluasan klub dilakukan setelah satu alur nyata terbukti.
- **Selesai jika:** respons penyedia nyata dan timestamp sumber diketahui, tidak mengarang rating resmi.

**B3 — Pengalaman susunan skuad**
- Implementasikan B0 dalam `src/squad-ui.js` dan CSS terkait dengan pengaturan formasi, pergantian pemain, bangku cadangan, pencarian/filter klub, dan peringatan `unrated`.
- **Selesai jika:** dua klub berbeda dipilih, formasi 5v5 dan perubahan XI diterapkan, pertandingan berfungsi, replay menjaga snapshot pemain dan UI lolos tes keyboard/mouse/mobile.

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
| 3 | B0 — UI formasi dan pemilihan klub ala FIFA/PES | **B0.1–B0.4b integrated (5v5); 11v11 future** | dua tim; inti di lapangan saja, cadangan di kanan; formasi dan instruksi 5v5; 274 tes |
| 4 | B1 — delta DATA-02 | **next** | diff kompatibilitas + tes |
| 5 | D1 — perbaiki harness VISUAL-01 | **blocked by failing WebGL diagnostic** | 8 skenario sah + capture |
| 6 | B2 — API-Football live | **blocked by secret/deploy config** | respons sumber asli, tanpa ekspos key |
| 7 | B3/C1/C2/D2 | **planned** | tes, playtest, QA |
| 8 | E1–E4 | **future research** | kelayakan & prototipe |

## Definisi 'Selesai' untuk tiap fitur

- Kode dan tes berada pada `main` atau release branch yang ditinjau, tanpa overwrite kontribusi lain.
- `npm ci`, `npm test`, `npm run build` hijau pada **commit hasil integrasi**.
- Uji browser/WebGL untuk perubahan visual atau kontrol, dan uji API live untuk klaim data aktual.
- Catatan risiko, sumber data, dan migrasi diperbarui.
- **Status rilis situs terpisah dari status merge GitHub**: tulis `deployed` hanya dengan bukti deployment.

## Kebijakan pelaporan

Laporan PM cukup menunjukkan **sudah merged**, **sudah tested**, **sudah browser-verified**, **sudah deployed**, atau **blocked**, masing-masing dengan referensi commit/run; hindari menyebut modul mandiri sebagai versi game yang sudah terbit.
