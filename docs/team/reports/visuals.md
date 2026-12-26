# Tim 03 — VISUAL-01: audit source yang dipulihkan dan harness penerimaan WebGL

**Tanggal:** 26 Desember 2026  
**Repository:** [gunawan043/hyperfootball](https://github.com/gunawan043/hyperfootball)  
**Base:** `main` setelah impor PM (commit integrasi `5d8bc749ccaee5414961ae51d57d8a7130dd5a14`, diikuti commit status `6f9b52ad1f5072a6470305296953459c9e56dfc0`)  
**Branch pekerjaan:** `team/visuals-webgl-validation`  
**Status penerimaan:** **NOT ACCEPTED / WEBGL EVIDENCE PENDING**  
**Deployment:** Tidak dilakukan; integrasi dan rilis tetap milik PM.

## Ringkasan bukti aktual

1. Akses baca/tulis GitHub sudah pulih. Root `main` kini berisi `package.json`, `src/footballer.js`, `src/player-motion.js`, `src/renderer.js`, `tests/player-visuals.test.js`, `tests/animation.test.js`, `tests/render-scene.test.js`, dan skrip build. Klaim PR laporan sebelumnya bahwa source belum diimpor sudah **kedaluwarsa**.
2. `src/footballer.js` mengekspor `createFootballer` dan membuat mesh manusia prosedural berartikulasi, tangan, kaki, sepatu, atlas material berbagi, rig, landmark `left/right-sole` dan `left/right-toe`. Model diberi metadata `heightMetres = 1.82`. `update` mengambil posisi, kecepatan, heading, pose gerak, kontak dan animasi, dan `setDetail` menangani low/medium/high.
3. `src/player-motion.js` mencatat target world-space telapak, plant state, contact events, kecepatan dan perubahan arah; solusi kaki mengikuti landmark yang direkam. `tests/player-visuals.test.js` dan `tests/render-scene.test.js` memuat uji CPU terhadap siklus aset, IK/tumpuan, tier kualitas dan kamera. Tes tersebut bukan bukti render GPU.
4. **Ketidakcocokan terhadap brief atlet v2:** source `src/footballer.js` yang ditemukan menampilkan satu profil kepala dan satu bentuk dasar rambut; warna rambut sedikit berubah berdasarkan nomor. Tidak ditemukan implementasi bentuk kepala/rambut `oval-crop`, `angular-swept`, `broad-curls` yang sebelumnya disebut sebagai hasil VISUAL-01. Perlu menemukan commit/kode visual v2 asli atau menetapkan gap ini sebagai pekerjaan integrasi tersendiri. Jangan menerima model ini sebagai sudah memenuhi tiga variasi.
5. Build/test terbaru **belum bisa dijalankan dalam runtime saat ini**: checkout via `git clone https://github.com/gunawan043/hyperfootball.git` gagal karena `Could not resolve host: github.com`; path workspace `/workspace/scratch` juga tidak ada. GitHub connector menyediakan pemeriksaan file dan commit tetapi tidak menjalankan npm.
6. **WebGL 2 berhasil diverifikasi melalui GitHub Actions** run [51929837603](https://github.com/gunawan043/hyperfootball/actions/runs/51929837603) pada commit `5c64cd6` (versi awal harness). Artifact [visual-01-webgl-evidence](https://github.com/gunawan043/hyperfootball/actions/runs/51929837603/artifacts) menyimpan `gpu.json`, metrik JSON/CSV dan screenshot model **aktual** pada 8 konfigurasi serta 8 pose. Device renderer: `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)`, WebGL 2, HeadlessChrome 145, viewport CSS 1150×900, DPR 1. Ini software rasterization, bukan GPU perangkat pengguna. Tangkapan menampilkan atlet berjersey, bersepatu, menyentuh lapangan dan 22 model dalam satu scene; anatomi kepala/rambut tetap sederhana, belum dapat dinyatakan kualitas fotorealistis. Screenshot sprint awal tidak diambil pada fase yang sama antara kualitas; commit lanjutan `dccd56e`/`a0758f1` mengatur pose beku yang identik dan kamera inspeksi lebih dekat. Bukti baru dari patch tersebut masih perlu diverifikasi.
7. GitHub Actions pada branch ini kini berjalan. Workflow utama `Hyperfootball CI` run [51929883783](https://github.com/gunawan043/hyperfootball/actions/runs/51929883783) selesai **success** pada commit `e0c0634`: langkah `npm ci`, `npm test`, `npm run build` semuanya **success**. Log mencatat **222 tes, 222 lulus, 0 gagal** dan `Worker validated: 4 game assets and server-only squad endpoint`. Workflow `VISUAL-01 WebGL diagnostic` run [51929903007](https://github.com/gunawan043/hyperfootball/actions/runs/51929903007) sudah meluluskan `npm ci`, `npm test`, dan `npm run build`; instalasi browser / render WebGL masih berjalan saat pengecekan ini. Jangan mengklaim benchmark berhasil sebelum selesai dan artifact diperiksa.

## Perubahan yang sudah disimpan

- `visual-benchmark.html`: UI diagnostik untuk memilih kualitas Tinggi/Ringan, 1/4/10/22 atlet, kamera depan/samping/belakang, delapan pose, tombol ukur, ekspor CSV dan screenshot.
- `src/visual-benchmark.js`: menggunakan **implementasi model asli** `createFootballer`, mengukur requestAnimationFrame selama 3 detik setelah warmup 3 detik, menghasilkan FPS nominal, 1% low dari interval, frame time p50/p95, WebGL vendor/renderer, `renderer.info.render.calls` dan `renderer.info.render.triangles`. Pengukuran merupakan browser frame cadence, **bukan GPU timestamp query**.
- `scripts/visual-browser-check.mjs`: Chromium headless dengan ANGLE SwiftShader, mengambil metrik dan screenshot seluruh delapan konfigurasi, sudut tambahan, dan delapan pose; gagal jika WebGL tidak ada, frame/triangles invalid, kanvas uniform, atau terdapat exception.
- `.github/workflows/visual-webgl.yml`: menjalankan `npm ci`, `npm test`, `npm run build`, memasang Playwright dalam CI, menjalankan Vite untuk halaman diagnostik dan mengunggah bukti di artifact `visual-01-webgl-evidence`.

**Keterbatasan eksperimen:** benchmark menggambar model atlet pada bidang rumput diagnostik tanpa crowd, stadium, bola/simulasi penuh, dan WebGL software fallback dapat berbeda jauh dari GPU nyata. Hasilnya tidak boleh disalahartikan sebagai FPS pertandingan produksi; tes WebGL otomatis harus diikuti peninjauan gambar (proporsi, wajah/rambut, sambungan, foot sliding) dan pengujian perangkat sasaran.

## Gate penerimaan

| Gate | Hasil |
|---|---|
| Pemetaan source dan kontrak model | Ditinjau melalui GitHub connector |
| Kontrak landmark kaki dan pose | Ada dalam implementasi; verifikasi visual menunggu |
| Proporsi tubuh / wajah / rambut | Render WebGL terlihat; karakter masih sederhana, penerimaan estetika ditahan |
| Tiga varian kepala & rambut atlet v2 | Tidak ditemukan pada source `main` yang diperiksa |
| Animasi jalan, sprint, dribel, umpan, tembakan, belok | Screenshot delapan pose telah dihasilkan pada WebGL software; perlu peninjauan artistik dan momen kontak |
| Preset Tinggi / Ringan | Render dan screenshot WebGL software sudah dihasilkan |
| 1/4/10/22 pemain | Delapan konfigurasi berhasil dirender di SwiftShader |
| Screenshot before/after | Screenshot Ringan/Tinggi tersedia, tetapi perbandingan awal tidak menggunakan fase pose identik; revisi harness untuk rekaman matched-pose sudah dikomit |
| FPS, frame time, draw calls, triangles aktual | Terukur pada SwiftShader; lihat tabel; bukan performa GPU target |
| Tes dan build repository terkini | **Lulus di GitHub Actions** (run 51929883783; ulang pada run visual 51929903007 telah lulus hingga tahap build) |
| Integrasi/merge | Tidak dilakukan |
| Deployment | Tidak dilakukan |

## Pengukuran WebGL aktual — baseline harness pertama

**Perangkat:** Chrome 145 headless, ANGLE Vulkan SwiftShader software, WebGL 2, viewport 1150×900 DPR 1. FPS mengukur jumlah frame requestAnimationFrame dalam jendela sampel 3 detik; p50/p95 adalah interval antarframe di browser. Data ini **bukan waktu GPU murni, tidak boleh digeneralisasi ke GPU desktop, dan bukan FPS pertandingan 5v5/11v11**. Ini menguji 1–22 model pada panggung diagnostik tanpa stadion penuh.

| Kualitas | Pemain | FPS | p50 ms | p95 ms | Draw calls | Segitiga |
|---|---:|---:|---:|---:|---:|---:|
| Ringan | 1 | 18.0 | 50.0 | 133.3 | 41 | 6,274 |
| Ringan | 4 | 20.7 | 50.0 | 50.1 | 161 | 25,090 |
| Ringan | 10 | 16.7 | 66.6 | 66.8 | 403 | 62,770 |
| Ringan | 22 | 10.3 | 100.0 | 166.6 | 885 | 138,082 |
| Tinggi | 1 | 17.7 | 66.6 | 66.7 | 82 | 12,886 |
| Tinggi | 4 | 9.7 | 100.0 | 116.7 | 325 | 51,538 |
| Tinggi | 10 | 6.0 | 150.1 | 299.9 | 819 | 129,010 |
| Tinggi | 22 | 4.7 | 249.9 | 516.7 | 1,799 | 283,786 |

**Temuan:** Beban draw call besar pada 22 atlet, terutama kualitas Tinggi. Screenshot memperlihatkan perbedaan jumlah detail serta shadow, tetapi proporsi masih bersifat prototipe prosedural. Kurangi draw calls/mesh, gunakan LOD terukur, dan benchmark perangkat sasaran sebelum target 60 FPS dianggap tercapai. Jangan mengubah rig atau animasi semata-mata demi mengoptimasi screenshot.


## Pemeriksaan matched-pose WebGL — revisi akhir harness

Run [51930304376](https://github.com/gunawan043/hyperfootball/actions/runs/51930304376) untuk commit `a0758f1` telah selesai dengan **success**. Tahap `Render actual athletes and collect WebGL evidence` dan `Upload screenshots, renderer details, and measurements` keduanya berhasil. [Artifact `visual-01-webgl-evidence`](https://github.com/gunawan043/hyperfootball/actions/runs/51930304376/artifacts) (id 17904718781, 2.7 MB) telah diunduh dan diperiksa. Validasi render tetap ANGLE SwiftShader (WebGL 2, software rasterizer) dan tidak bisa menggantikan pengujian GPU pengguna.

Revisi capture membekukan waktu animasi pada `t=0.75` sehingga model kualitas Ringan dan Tinggi pada screenshot berdiri di pose dan sudut kamera yang sama; kamera tunggal diperbesar agar proporsi, leher, rambut, sambungan bahu, serta kaki terlihat lebih jelas. Pembuatan delapan screenshot pose, scene 22 atlet, dan berkas metrik tetap berhasil. Dari visual close-up: **siluet manusia terbaca, tetapi kepala/rambut masih generik, wajah sangat sederhana, sambungan bahu terlihat berupa segmen terpisah, dan detail anatomis belum masuk taraf hyperrealistic**. Sepatu berposisi dekat permukaan rumput pada frame yang ditangkap, namun **foot sliding saat bergerak dan kontak pada setiap event bola tidak dapat dibuktikan oleh screenshot statis**.

### Metrik matched-pose run 51930304376 (software WebGL, bukan GPU target)

| Kualitas | Atlet | FPS | Frame p50 ms | Frame p95 ms | Draw calls | Segitiga |
|---|---:|---:|---:|---:|---:|---:|
| Ringan | 1 | 13.3 | 50.0 | 200.0 | 41 | 6,274 |
| Ringan | 4 | 18.7 | 50.0 | 66.7 | 161 | 25,090 |
| Ringan | 10 | 15.7 | 66.6 | 66.8 | 403 | 62,770 |
| Ringan | 22 | 10.3 | 100.0 | 100.1 | 885 | 138,082 |
| Tinggi | 1 | 11.7 | 83.4 | 166.6 | 82 | 12,886 |
| Tinggi | 4 | 8.3 | 133.2 | 133.4 | 325 | 51,538 |
| Tinggi | 10 | 6.3 | 166.6 | 183.3 | 819 | 129,010 |
| Tinggi | 22 | 3.9 | 283.2 | 550.0 | 1,799 | 283,786 |

Perbedaan FPS antarrun dipengaruhi CPU runner, load dan interval RAF; draw calls dan jumlah segitiga stabil pada dua run. Skala draw call harus menjadi prioritas pengoptimalan visual, misalnya menggabungkan dekorasi/mesh statis dan mengevaluasi instancing yang tidak memengaruhi rig atau identitas pemain. **Tidak ada game release atau penggabungan ke main dari Tim Visual**.

**Keputusan saat ini:** WebGL model aktual **TERVERIFIKASI** pada software rasterizer. Penerimaan VISUAL-01 secara keseluruhan **BELUM DIBERIKAN**, karena tiga variasi kepala/rambut belum muncul pada source, deformasi/foot sliding bergerak belum lulus tinjauan artistik berurutan, dan benchmark GPU perangkat target belum tersedia. Draft PR #5 berisi harness dan laporan siap direview PM sebagai tooling diagnostik; bukan implementasi v2 final.

## Cara verifikasi PM

Pada checkout PR branch ini di lingkungan dengan akses internet dan WebGL:

```sh
npm ci
npm test
npm run build
npm install --no-save --package-lock=false playwright@1.58.2
npx playwright install --with-deps chromium
npm run dev -- --port 4173 --strictPort
# terminal lain:
node scripts/visual-browser-check.mjs
```

Periksa artifact `visual-artifacts/` termasuk `gpu.json`, `measurements.json`, `measurements.csv`, gambar `visual-low/high-<n>-front.png`, sudut samping/belakang, delapan screenshot pose. Jika run gagal, lihat `failure.txt` dan `failure.png`. Render SwiftShader yang valid tidak menggantikan acceptance pada GPU target pengguna.

Sebelum PM mengizinkan merge fitur Visual, cocokan kode atlet v2 asli dan tiga varian kepala/rambut, uji high/low dengan 1/4/10/22 pemain pada WebGL, verifikasi dokumentasi before/after, tangani defect terukur, lalu uji full regressions ulang. PR ini **siap sebagai alat pengujian untuk direview**, bukan sebagai klaim milestone VISUAL-01 selesai.

## VISUAL-02 — desain setelah VISUAL-01 diterima

Rencanakan wajah orisinal dengan bentuk rahang/kelopak/mata/hidung/bibir berbeda; material kulit PBR dengan micro-normal dan roughness terkontrol; potongan dan hairline rambut serta LOD alpha; jersey dengan tenunan, lipatan dan jahitan; pencahayaan siang/senja/malam; motion blending, planted feet dan weight transfer. Semua harus mempertahankan world-space foot landmarks, rig/joint names, identitas skuad, snapshot replay, hak penggunaan aset dan framerate yang terukur. PES/eFootball hanya patokan kualitas, bukan sumber penyalinan mesh, tekstur atau animasi.
