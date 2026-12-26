# Hyperfootball — Fase E: Simulasi Sepak Bola Penuh

**Tanggal peninjauan:** 26 Desember 2026. **Repo:** `gunawan043/hyperfootball`.  
**Prioritas terbaru:** pemilik proyek menunda Fase B/API dan Fase D/grafis sampai data asli tersedia. Fase E dikerjakan secara modular, dengan game 5v5 yang sudah berjalan tetap tidak berubah.

## Audit penerimaan Fase E — 27 Desember 2026

Status fase ini **belum selesai seluruhnya**. Perubahan berikut sudah diuji dan digabung ke `main`:

| Bagian | Status implementasi | Bukti |
| --- | --- | --- |
| E1 — formasi 11v11 | Fondasi/lab terintegrasi | PR #30, 11 pemain aktif masing-masing tim, 5 preset, 12 cadangan demo |
| E2 — aturan dan tendangan gawang | Perbaikan restart terintegrasi | [PR #31](https://github.com/gunawan043/hyperfootball/pull/31), 337/337 tes pada PR, browser/WebGL lulus |
| E3 — laga liga terhubung ke karier | Integrasi fixture terverifikasi | [PR #32](https://github.com/gunawan043/hyperfootball/pull/32), 337/337 tes pada PR, browser/WebGL lulus |
| E4 — penghubung lockstep dua manusia | Driver deterministik terintegrasi, **tanpa jaringan** | [PR #33](https://github.com/gunawan043/hyperfootball/pull/33), 342/342 tes pada PR, browser/WebGL lulus |
| E3 — penguatan simpan/muat karier | Penyimpanan utama dan migrasi backup lama terintegrasi | [PR #34](https://github.com/gunawan043/hyperfootball/pull/34), 341/341 tes pada PR, browser/WebGL lulus |

### Perbaikan E2 yang dapat diuji

- Pertama kali bola ditendang dari goal kick, throw-in atau corner kick, penerima langsung tidak dihukum offside. **Operan kedua kembali dinilai seperti permainan biasa**; origin restart tidak boleh bocor ke fase berikutnya.
- Goal kick otomatis dilepas dari kaki penjaga gawang baik untuk lawan AI maupun dua manusia lokal, sehingga pertandingan 11v11 tidak macet saat kiper tidak bisa dipilih secara manual. Ini prosedur prototipe, bukan simulasi semua keputusan wasit dan teknik goalkeeper.
- Dasar aturan: [IFAB Law 11 edisi 2026/27](https://www.theifab.com/laws/latest/offside/), pengecualian offside untuk ketiga restart tersebut.

### Perbaikan E3 yang dapat diuji

- 11v11 LAB mengikat pertandingan ke satu ID fixture. Putaran kedua membalik klub Home/Away sesuai jadwal; transfer karier masuk ke skuad pertandingan berikutnya.
- Hasil dikirim sekaligus ke ledger liga dan karier setelah memvalidasi fixture, arah pertandingan dan skor. Tidak dapat mencatat satu skor berkali-kali ke laga berbeda; musim baru hanya sesudah semua fixture selesai.
- Penguatan simpan/muat agar satu ledger menjadi sumber kebenaran, migrasi backup liga lama dan uji reload **sudah terintegrasi** melalui [PR #34](https://github.com/gunawan043/hyperfootball/pull/34). Penyimpanan karier browser tetap lokal, bukan cloud save lintas perangkat.

### Perbaikan E4 yang dapat diuji

- `FullMatchLockstepSession` menggabungkan journal dua paket pemain ke `FullMatchSimulation` melalui fixed-step 60 Hz, hanya saat kedua sisi hadir.
- Paket datang terbalik atau dikirim ulang tidak menambah frame. Paket hilang menahan permainan tanpa membuat input palsu; jeda babak menahan buffer hingga pertandingan dilanjutkan.
- Fingerprint frame mendeteksi hasil state yang menyimpang, tetapi bukan tanda tangan kriptografis, anticheat, atau otoritas server.

### Pekerjaan yang **masih terbuka** untuk Fase E akhir

1. **E1:** masuk 11v11 dari alur Kick Off utama, roster nyata setelah Fase B diizinkan, pengelolaan line-up skala besar, dan pengujian perangkat akhir.
2. **E2:** keunggulan wasit/advantage, deflection dan offside aktif yang lebih lengkap, tambahan waktu, adu penalti yang terhubung pertandingan/piala, AI 22 pemain, kartu, penjaga gawang, set piece, fisika bola serta seluruh variasi aturan; uji determinisme lintas perangkat.
3. **E3:** kalender karier panjang, kontrak, gaji, cedera, scouting, transfer lawan, promosi/degradasi, registrasi pemain, database andal dan UI manajer.
4. **E4:** server otoritatif, protokol transport nyata, otentikasi, jaringan lintas perangkat, latency/jitter, reconnect, rollback, rate limit, anti-cheat dan pengujian keamanan/performa. **Online multiplayer belum playable.**
5. **Deploy:** perubahan `main` bukan bukti situs publik sudah menerima build terbaru. Penerbitan butuh target hosting dan verifikasi versi yang dapat dibuka.

Batas tetap: **Fase B API dan Fase D grafis ditunda**, keyboard/mouse tetap input utama PC, dan 5v5 production tidak diganti mesin 11v11 LAB yang masih eksperimental.

## Pemisahan produk

- **Kick Off 5v5:** `src/match-simulation.js`, `src/formation-presets.js`, `src/roster.js`, renderer WebGL dan multiplayer keyboard saat ini. Semua kontrak ini tetap tersedia.
- **11v11 LAB (eksperimen):** `/full-match-lab.html`. Memakai engine 11v11 baru, tampilan 2D sementara (bukan model atlet D), dengan 22 pemain aktif dan 12 cadangan fiktif untuk uji tanpa API.
- Bukan berarti transisi 5v5 → 11v11 sudah menjadi satu engine tunggal. Keduanya sengaja diisolasi untuk mencegah regresi dan membantu validasi aturan.

## E1 — Model pertandingan 11v11 dan formasi

**Modul:** `src/full-match-formations.js`.

- Lapangan 105×68 m, gawang 7,32 m, area penalti 16,5 m, radius tengah 9,15 m.
- Lima formasi berbeda dengan tepat satu GK dan sepuluh pemain lapangan: **4-3-3, 4-4-2, 4-2-3-1, 4-2-2-2, dan 3-5-2**.
- Identitas `id` pemain dan klub stabil; tidak boleh dipakai ganda di dua tim.
- Validasi XI terhadap katalog lokal/real yang tersedia, pemeriksaan kiper, pemilihan otomatis berprioritas posisi asli, dan pemisahan cadangan.
- Snapshot bertipe `schemaVersion:2` untuk full match; kontrak skuad 5v5 `schemaVersion:1` tidak diubah.
- Data demo diberikan label *fictional*. Rating, wajah, lisensi, dan profil klub asli **tidak** dikarang.

**Masih diperlukan untuk E1 akhir:** adapter API dan roster 11v11 nyata setelah Fase B diaktifkan; integrasi diagram 11v11 di layar Team Management utama; kompatibilitas data klub/kompetisi besar serta migrasi penyimpanan yang sesungguhnya.

## E2 — Aturan dan pertandingan 11v11

**Modul:** `src/full-match-simulation.js`, `src/full-match-rules.js`, `src/full-match-shootout.js`.

Yang sudah dibuat sebagai **prototipe**, harus diuji di CI/browser:

- Loop simulasi deterministik fixed-step 60 Hz; 11 pemain aktif per sisi, pergerakan manual satu/dua manusia, sisa pemain bergerak otomatis dan kiper dasar.
- Formasi awal, kick-off, babak pertama dan kedua, jam pertandingan dan full-time.
- Operan, tembakan, penguasaan bola, gol, throw-in, corner, goal kick, restart serta offside yang dinilai pada saat umpan dan dihukum ketika penerima aktif memainkan bola. Pengecualian dari lemparan ke dalam, sepak pojok, dan tendangan gawang.
- Tackle, pelanggaran kontak, tendangan bebas langsung, penalti saat pelanggaran di area, kartu kuning/merah (termasuk dua kartu kuning), pemain dikeluarkan, batas pergantian 5 pemain dalam 3 jendela (tanpa membebani interval babak).
- Simulasi adu penalti berbasis seed dengan seri awal dan sudden death. Nilai peluang buatan hanyalah mekanik lokal, bukan atribut resmi pemain atau peraturan lengkap.

**Masih diperlukan untuk E2 akhir:** kalibrasi fisika bola 3D, arah gerak/AI 11v11 yang lebih masuk akal, garis offside dengan active involvement/deflection yang lengkap, hukuman kartu yang terintegrasi pada setiap bentuk pelanggaran, advantage, aturan penjaga gawang detail, VAR, set piece taktikal, tambahan waktu, aturan kompetisi yang berubah, semua tahap adu penalti di layar 3D, pengujian penuh pada perangkat fisik serta benchmark 22 model. Prototipe saat ini tidak boleh disebut FIFA/PES setara.

## E3 — Kompetisi, turnamen, dan karier

**Modul:** `src/full-match-competition.js`, `src/full-match-career.js`.

- Liga satu/dua putaran, jadwal round-robin, tabel 3/1/0 poin, selisih gol dan tie-break deterministik.
- Piala sistem gugur dengan bye, hasil pertandingan, penentuan kemenangan lewat penalti, penyelesaian babak dan final.
- Mode manajer *offline* (klub fiktif), budget kredit simulasi, transfer antarklub dengan identitas pemain tetap, batas minimal XI, sesi latihan dengan perkembangan XP yang **tidak mengubah rating resmi**.
- Hasil pertandingan, pergantian musim setelah seluruh fixture selesai, JSON save/load dengan validasi identitas dan batas ukuran. Di 11v11 LAB ada UI liga mini dan kontrol dasar karier.

**Masih diperlukan untuk E3 akhir:** karier panjang dengan kalender dan jadwal resmi, kontrak/gaji/cedera, AI transfer, scouting, promosi/degradasi, taktik kompetisi yang memengaruhi gameplay, database/save yang kuat, pendaftaran skuad yang realistis, serta UI manajer lengkap.

## E4 — Multiplayer online dan sinkronisasi

**Modul:** `src/full-match-sync.js`.

- Protokol input per frame untuk dua sisi, tipe nilai terbatas, pengurutan nomor frame, penyangga out-of-order dan deduplikasi, **tanpa menebak input yang hilang**.
- Fingerprint deterministik atas snapshot untuk mendeteksi kemungkinan desinkronisasi, bukan bukti keamanan atau anticheat.
- Tes urutan pengiriman yang berbeda tetapi menghasilkan snapshot sama.

**Belum ada server online**: autentikasi, WebSocket/WebRTC, validasi host otoritatif, rekonsiliasi/rollback, prediksi input dan kompensasi latensi, reconnect, anti-cheat, rate limiting, NAT, cloud room, penyimpanan, serta evaluasi biaya jaringan. E4 **tidak boleh dinyatakan selesai/playable online** sebelum semua prasyarat tersebut disediakan dan diuji lintas jaringan.

## Rantai pengujian dan acceptance gate

1. `npm test`: validasi formasi 11, kiper, identitas stabil, transisi babak, offside, kartu, tembakan, gol, 5 pergantian/3 jendela, seed penalti, liga/piala, karier/save, pengiriman paket dan determinisme 30/60Hz.
2. `npm run build`: membangun **kedua** halaman (Kick Off 5v5 dan 11v11 Lab) beserta Worker. Build tidak boleh menampilkan kredensial API.
3. Chromium smoke: jalur 5v5 lama tetap berfungsi (kontrol, replay, WebGL), lalu buka `/full-match-lab.html`, cek 22 atlet + cadangan, formasi, dua keyboard manusia, pergantian yang sah, dan screenshot.
4. Hanya gabung ke `main` jika semua acceptance tersebut lolos; deploy ke situs publik terpisah dan harus ada bukti URL serta revision production. **Commit GitHub bukan bukti penerbitan situs.**
5. Evaluasi E1–E4 secara jujur. Ini iterasi fondasi; PR yang lulus tidak otomatis membuat Fase E keseluruhan selesai.

## Urutan berikutnya tanpa API

Selesaikan dan uji modul E1–E4 di lab, fokus kalibrasi aturan E2, lalu perluas roster/UI E1, kompetisi E3, dan penelitian sinkronisasi E4. Biarkan Fase D model/potret menunggu kebutuhan data asli. Jangan membatalkan kontrol keyboard/mouse, mode lokal dua pemain, dan 5v5 yang sudah ada.
