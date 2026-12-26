# Spesifikasi UI — Pemilihan Klub & Formasi Hyperfootball

**Status:** keputusan desain Fase B (B0) — 26 Desember 2026.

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
