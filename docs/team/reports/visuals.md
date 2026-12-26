# VISUAL-01 — checkpoint pemulihan GitHub dan gerbang penerimaan visual

**Tanggal:** 2026-12-26  
**Tim:** 03 — Fifa Game · Visual & Animasi  
**Status:** BLOCKED ON CANONICAL SOURCE IMPORT; NOT ACCEPTED.  
**Branch pelaporan:** `team/visuals-animation`

## Verifikasi yang benar-benar dilakukan

- Repository `gunawan043/hyperfootball` dapat diakses melalui konektor GitHub, dengan izin baca/tulis.
- Branch `main` berada pada commit bootstrap `29cb94f223e19fa7a751a9c6ef0c4d046ca1e0cf`; isi root yang diperiksa hanya `.gitignore` dan `README.md`.
- `README.md` menyatakan secara eksplisit bahwa baseline game kanonis belum diimpor dan branch default belum dapat dimainkan.
- Branch `team/gameplay-ai` yang diperiksa juga hanya memperlihatkan `README.md` pada root.
- Path `AGENTS.md`, `docs/team/README.md`, `docs/team/03-visuals-animation.md`, `docs/team/reports/visuals.md`, implementasi model atlet v2, dan fixture diagnostik **belum tersedia pada checkout GitHub yang diperiksa**.
- Klaim historis tentang commit model `3e6346a`, laporan `daf12ba`, jumlah tes, dan optimasi geometri **belum dapat direproduksi pada repository GitHub ini**. Angka historis tersebut bukan hasil pengujian ulang.

## Hasil penerimaan

| Kriteria | Status | Bukti |
|---|---|---|
| Proporsi tubuh dan siluet | Belum diuji | Source model tidak ada |
| Tiga variasi kepala/rambut | Belum diuji | Source model tidak ada |
| Sambungan anggota tubuh | Belum diuji | Source model tidak ada |
| Kontak kaki / IK | Belum diuji | Source model tidak ada |
| Jalan, sprint, dribel, umpan, tembak, belok | Belum diuji | Source animasi/simulasi tidak ada |
| Ringan dan Tinggi | Belum diuji | Renderer aplikasi tidak ada |
| WebGL render model aktual | Belum diuji | Scene/model aktual tidak ada |
| Render 1/4/10/22 atlet | Belum diuji | Benchmark belum dapat dijalankan |
| FPS, frame time, draw calls, triangle count | Tidak tersedia | Tanpa WebGL benchmark |
| Before/after screenshot aktual | Tidak tersedia | Model dan baseline visual belum diimpor |
| Tes dan build | Tidak dijalankan | package/config/source tidak tersedia |

**Tidak ada bug model yang diperbaiki, perubahan kontrak animasi, ataupun deployment.** Tidak aman mengklaim penerimaan visual berdasarkan fixture CPU historis atau benchmark sintetis yang tidak memakai aset aktual.

## Permintaan pemulihan source ke PM

1. Import atau push checkout kanonis yang memuat model atlet v2, source renderer, tes, konfigurasi build, dokumen koordinasi, dan bukti visual terdahulu, dengan riwayat commit bila memungkinkan. Jangan gunakan force-push yang menimpa pekerjaan tim lain.
2. Verifikasi hubungan dengan commit `3e6346a` dan `daf12ba` dari checkpoint sebelumnya; jika tidak ada pada riwayat repo baru, dokumentasikan pemetaan commit sebelum cherry-pick/integrasi.
3. Pertahankan `main` milik PM dan branch review visual yang aktif; lakukan pekerjaan selanjutnya di branch tim tersendiri.
4. Setelah source ada, jalankan tes dan build dengan perintah resmi project; jangan menerima hasil tes historis sebagai hasil branch terbaru.
5. Gunakan harness/scene diagnostik dari source asli untuk screenshot kamera identik (depan/samping/belakang; kepala/rambut; kaki dan contact frame), preset Ringan dan Tinggi.
6. Ukur `1, 4, 10, 22` atlet dengan waktu warm-up dan sampel pengukuran tetap. Catat browser, versi renderer, OS/GPU, resolusi, DPR, preset, average FPS, 1% low FPS, median/p95 frame time, `renderer.info.render.calls`, dan `renderer.info.render.triangles`. Gunakan screenshot/rekaman WebGL aktual.
7. Perbaiki hanya defect visual yang terkonfirmasi; lindungi kontrak sendi, landmark kaki/bola, snapshot replay dan identitas pemain.
8. Serahkan kembali laporan beserta bukti ke PM dan minta review. Status **VISUAL-01 ACCEPTED** hanya setelah pemeriksaan WebGL aktual berhasil.

## VISUAL-02 — rancangan bersyarat

Setelah penerimaan VISUAL-01, perluas wajah orisinal (anatomi kelopak, mata, hidung, bibir, telinga, rahang), normal/roughness kulit, variasi rambut dan hairline, jersey/kerutan, pencahayaan kulit saat siang/senja/malam, transisi gerakan natural dan LOD yang dapat dibenchmark. Gunakan PES/eFootball hanya sebagai referensi kualitas, bukan untuk menyalin mesh, texture, animasi atau wajah tanpa hak.

## Keputusan integrasi

**Jangan merge sebagai implementasi visual yang sudah diterima.** Branch ini berisi checkpoint yang bisa diaudit saja. Source atlet v2 dan pemeriksaan WebGL aktual adalah prasyarat mutlak bagi penerimaan.
