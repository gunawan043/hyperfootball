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
6. Chromium lokal sudah pernah gagal inisialisasi EGL/ANGLE pada percobaan sebelumnya; **tidak ada screenshot aktual, konteks WebGL yang dikonfirmasi, metrik FPS aktual, ataupun bukti before/after baru yang sah** dalam checkpoint ini.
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
| Proporsi tubuh / wajah / rambut | Belum dinilai pada WebGL |
| Tiga varian kepala & rambut atlet v2 | Tidak ditemukan pada source `main` yang diperiksa |
| Animasi jalan, sprint, dribel, umpan, tembakan, belok | Tersedia mode diagnostik; belum diverifikasi WebGL |
| Preset Tinggi / Ringan | Tersedia pada harness; belum diverifikasi GPU |
| 1/4/10/22 pemain | Tersedia pada harness; belum ada hasil pengukuran |
| Screenshot before/after | Belum tersedia |
| FPS, frame time, draw calls, triangles aktual | Belum tersedia |
| Tes dan build repository terkini | **Lulus di GitHub Actions** (run 51929883783; ulang pada run visual 51929903007 telah lulus hingga tahap build) |
| Integrasi/merge | Tidak dilakukan |
| Deployment | Tidak dilakukan |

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
