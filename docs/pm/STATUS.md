# PM Status — 2026-12-27

## UI-05 — side bench di Team Management (27 Desember 2026)

- Memindahkan panel cadangan dalam Team Management ringkas ke
  **kanan** lapangan untuk mode satu dan dua manusia, tanpa
  menduplikasi pemain inti di luar marker lapangan.
- Dua manusia tetap melihat dua panel bersama; solo hanya mengatur
  satu tim pemain, lawan CPU ditampilkan sebagai lawan.
- CSS menambahkan daftar cadangan vertikal, scroll mandiri dan layout
  horizontal adaptif hingga viewport mobile 560 px.
- Browser Smoke menegaskan posisi bench relatif lapangan,
  jumlah pemain inti, dan pemisahan cadangan pada satu/dua tim.
  Tes/build/browser final wajib hijau sebelum merge; belum
  menyatakan rendering atlet 11v11 3D tersedia.

---



## DATA-08 — pemantauan kuota pada 11v11 dan 5v5 (27 Desember 2026)

- Menambahkan `src/api-usage-status.js`: normalisasi ketat
  status server `/api/roster-status` dan pemisahan
  angka **Worker lokal** dari kuota total API-Football.
- Panel 11v11 menampilkan penggunaan Worker, sisa budget,
  waktu reset UTC/WITA, serta jumlah klub cache segar/lama;
  tombol refresh status tidak memanggil penyedia.
- Shortcut latihan 5v5 menampilkan informasi kuota yang sama
  setelah membaca skuad via Worker, tanpa memodifikasi game.
- Kuota internal habis, cap per menit dan sinyal provider hampir
  habis dibedakan. Missing/legacy fields fail-closed.
- Tes unit, browser dan build wajib lulus di SHA final sebelum
  integrasi `main`. Tidak ada klaim bahwa secret live sudah
  diverifikasi oleh endpoint diagnostik.

---



## DATA-07 — statistik musim terbatas, sesuai permintaan (27 Desember 2026)

- Menambahkan route server-only `GET /api/player-stats?team=ID&page=1..3`
  menggunakan `FOOTBALL_ENRICH_PLAYER_STATS=1` dan
  `FOOTBALL_STATS_SEASON` yang **ditentukan operator**, bukan dari
  browser. Default nonaktif, jadi tidak memakan kuota tersembunyi.
- Setiap page stats menggunakan D1 lease/cache 7 hari, batas global
  Worker 80/day dan 8/minute, serta allowlist `FOOTBALL_TEAM_IDS`
  yang sudah ada. Paket Free hanya mendukung maksimal tiga halaman.
- Statistik pemain/kompetisi ditampilkan sebagai referensi read-only di
  panel pertandingan utama 11v11, tanpa menghitung OVR, menimpa skuad,
  transfer atau karier demo. Foto/URL provider tidak diload.
- Data statistik tidak dijamin lengkap untuk seluruh musim atau dunia;
  error musim tidak tersedia dan batas halaman dijelaskan kepada pengguna.
- Lulusnya pengujian mock tidak membuktikan endpoint produksi benar-benar
  dapat mengakses musim yang dipilih. Aktivasi perlu operator Site.

---



## DATA-06 — richer real-club metadata, zero new upstream calls (27 Desember 2026)

- Tambah parser ketat `src/api-club-profile.js` agar data resmi
  `/teams?id=ID` mengisi `teamDetails.founded`, `venue.name`,
  `venue.city`, `venue.capacity`, dan `venue.surface` hanya bila valid.
  Respons yang sama sebelumnya hanya dipakai untuk `country`; tidak ada
  request provider tambahan di atas opt-in metadata bulanan.
- `src/roster.js` melestarikan profil klub berikut timestamp dan flag
  metadata stale melalui normalisasi, impor dan merge.
- Team Management 5v5 serta pemilihan klub 11v11 menampilkan profil
  valid tanpa menduplikasi pemain inti di bangku cadangan atau
  mengubah karier offline.
- Tes Unit/D1 dan Browser Smoke mencakup cache 30 hari, partial
  failure, validasi input HTML berbahaya, tanpa foto eksternal,
  liga/OVR tidak dikarang.
- Penerimaan: semua tes, build dan smoke final SHA branch, baru
  merge. API live Site tetap memerlukan deployment versi `main`.

---



## DATA-05 — API Free tier 100 calls/day (2026-12-27)

- Worker kini menahan permintaan upstream dengan reservasi D1 terpusat:
  **80 request/hari UTC dan 8/menit**, memberi cadangan untuk batas
  paket gratis 100/hari dan 10/menit.
- Cache skuad 7 hari dan metadata negara klub opsional 30 hari tetap
  digunakan. Pemain yang membuka halaman berulang memakai cache yang
  sama tanpa quota tambahan. Ketika header `x-ratelimit-requests-remaining`
  menunjuk 20 atau kurang, Worker menahan permintaan baru sampai reset UTC.
- `/api/roster-status` menambahkan penghitung quota lokal Worker,
  sisa anggaran, dan waktu reset. Tidak mengekspos API key atau ID klub.
  Pengujian mengukur 8 per menit, 80 per hari, paralel, cache, dan header
  provider. Rencana: [API_FREE_TIER_BUDGET.md](../../docs/API_FREE_TIER_BUDGET.md).
- Batas cakupan: maksimal 8 klub nyata dalam allowlist saat ini; API Free
  bukan jaminan semua statistik dunia, semua riwayat, atau OVR sah.
- **Catatan:** sukses CI tidak membuktikan key produksi yang sudah dirotasi
  telah aktif. Status deployment harus diperiksa terpisah.

---



## API-05 — gate produksi dua klub nyata (2026-12-27)

Melanjutkan Fase API setelah [PR #50](https://github.com/gunawan043/hyperfootball/pull/50), agar pembagian mode terbaru benar-benar terjaga: pertandingan utama **11v11 klub nyata**, latihan **5v5**.

- `/full-match-lab.html?mode=real` kini melakukan preflight baca-saja `/api/roster-status`. Pengguna menerima pesan pasti jika secret `API_FOOTBALL_KEY` belum dikonfigurasi, binding/migrasi D1 gagal, atau daftar `FOOTBALL_TEAM_IDS` kurang dari dua klub resmi. Preflight tidak memakai kuota penyedia dan tidak memperlihatkan secret atau ID klub.
- Setelah preflight lolos, game tetap membutuhkan dua skuad unik API yang masing-masing cukup untuk 11v11 sebelum membuka kickoff; tim demo tidak boleh disamarkan sebagai sumber nyata. `npm run check:live-api` juga menolak Site yang konfigurasi timnya kurang dari dua atau hasil impor skuadnya hanya satu klub/kurang dari sebelas pemain.
- Ditambahkan tes deterministik untuk preflight, error 503 cache dan CLI acceptance; Browser Smoke memeriksa indikator *secret missing*, blokir tanpa skuad dan mulai pertandingan dua tim.
- Pemeriksaan repository GitHub publik menunjukkan `.openai/hosting.json` menyatakan binding `DB`, tetapi **tidak menyediakan nilai secret maupun URL deployment yang sudah terverifikasi**. Endpoint GitHub untuk membaca metadata secret/deploy tidak tersedia melalui konektor ini. Tidak ada klaim bahwa key sudah didapat atau bahwa Site live bisa melakukan autentikasi.
- Penerimaan akhir wajib CI tes/build dan Browser Smoke di SHA PR yang sama; status merge ditentukan oleh hasil aktual, bukan dokumen ini.

---



## Pemisahan mode sesuai koreksi pemilik proyek — 27 Desember 2026

Perubahan pada [PR #50](https://github.com/gunawan043/hyperfootball/pull/50) telah disesuaikan: **11v11 adalah pertandingan utama dengan klub dan pemain nyata dari API**; **5v5 adalah latihan (sparing 3D)**, bukan pertandingan kompetisi utama. Jalur utama `/full-match-lab.html?mode=real` hanya membuka kickoff ketika **dua klub nyata** dengan roster 11v11 valid telah diterima dari server. Tidak boleh diam-diam memakai tim demo dengan label *real*; jika sumber belum tersedia, tersedia link demo terpisah, dan tombol real dikunci.

`/?practice=5v5` untuk latihan 5v5 dengan roster API jika tersedia dan fallback tim demo tanpa merusak data pengguna. Drill 2v1 tetap terpisah. Pengujian mencakup validasi dua klub nyata, penolakan satu klub/klub demo, 22 pemain, tidak memodifikasi karier, mode latihan 5v5, dan fallback.

**Catatan QA:** merger hanya setelah pengujian Node, build produksi dan browser/WebGL final berhasil. Aktivasi API live belum terbukti sampai secret hosting dan respons Site tervalidasi. Data nyata di sini berarti nama/ID/skuad pemain, bukan model atlet/wajah/OVR yang masih ditunda.

---

## DATA-04 — integrated API sync resilience (27 Desember 2026)

[PR #49](https://github.com/gunawan043/hyperfootball/pull/49) **sudah digabung** ke `main` pada commit [`4f68c2e`](https://github.com/gunawan043/hyperfootball/commit/4f68c2e54dde799259b20b95abe6eab7e68819ce).

- [CI PR #49](https://github.com/gunawan043/hyperfootball/actions/runs/52057240479): **445/445 tes lulus**, build produksi berhasil.
- [Browser/WebGL PR #49](https://github.com/gunawan043/hyperfootball/actions/runs/52057240469): **lulus** pada SHA final `7c0e0cdf`; mencakup game, kontrol, laboratorium 11v11 dan regresi antarmuka.
- Perubahan: metadata `stale` tidak hilang ketika digabung/disimpan, transparansi usia sumber per klub, streaming 2 MiB dengan penolakan redirect, data D1 `/api/roster-status` tanpa request provider, dan skrip `npm run check:live-api` untuk pemeriksaan publik tanpa credentials di CLI.
- **Gate nyata masih terbuka:** API key pada secret Site dan URL deployment produksi belum diberikan/diverifikasi. Data feed live belum boleh diklaim berhasil, dan nilai OVR yang tidak berasal dari sumber kredibel tetap kosong.

---



## DATA-04 — diagnostics & stable stale information (2026-12-27)

Source branch: `feat/api-roster-freshness-diagnostics`.

- Preserve provider `source.stale` through normalized data and catalog persistence. The source import reports the count of stale clubs and oldest fetch time; a misleading `ready` with stale data is conservatively displayed as `partial`.
- Share a 2 MiB streaming response-bound implementation across compact and advanced Team Management. Oversize / invalid streamed bodies cannot replace a user draft.
- Add a read-only no-upstream status with D1 cache freshness, retrying and last successful cached fetch counters. No secret, club ID or provider raw errors in public JSON; `liveVerified` remains false.
- Regression tests include corrupt payloads, stale-to-fresh transitions, transfer-safe imports, streamed overrun cancellation, cached default club lookup, and no additional API calls.
- Added `npm run check:live-api -- https://your-https-site` to validate deployed revision, ready server configuration and usable API roster without passing a provider key. It must report `providerCurrentAuthVerified:false` for a cache-served response. The operator must set secret on hosting and check the Site independently.

- The complete game CI/build and browser smoke on the latest PR head are acceptance gates. Successful tests cannot substitute for deploying and testing a live `API_FOOTBALL_KEY` in the hosting environment.

---



## DATA-03 — rilis integrasi kode API (27 Desember 2026)

[PR #48](https://github.com/gunawan043/hyperfootball/pull/48) **merged** ke `main` sebagai [`463b583`](https://github.com/gunawan043/hyperfootball/commit/463b583af824cbdd6f89f28d5ea68f8d9db9ae2c).

- CI pada head PR `fdfd29c`: [run 52038869791](https://github.com/gunawan043/hyperfootball/actions/runs/52038869791), **436/436 tes lulus dan build berhasil**.
- Chromium/WebGL browser smoke pada head PR sama: [run 52038869720](https://github.com/gunawan043/hyperfootball/actions/runs/52038869720), **berhasil**, termasuk simulasi dengan klub API tiruan di 11v11 dan pemulihan fixture karier.
- Implementasi: server-only secret readiness probe; validasi binding D1; metadata negara asli dengan cache bulanan opsional; age pemain dari provider; pilihan klub API 5v5; laga persahabatan 11v11 nyata-vs-nyata atau nyata-vs-demo **tanpa menulis hasil ke karier**.
- **Batas gate live**: tidak ada bukti secret `API_FOOTBALL_KEY` di hosting aktif atau respons penyedia produksi pada sesi ini. Karena itu status layanan **kode terintegrasi, API live belum terverifikasi**. Grafis wajah, rating resmi, lisensi, karier data nyata dan online multiplayer belum dikerjakan.

---



# DATA-03 — integrasi API diaktifkan kembali (27 Desember 2026)

Pemilik proyek telah meminta melanjutkan Fase B setelah milestone Fair Play. Pengerjaan terkonsolidasi pada [PR #48](https://github.com/gunawan043/hyperfootball/pull/48).

- Sistem Worker/D1 API-Football v3 yang sudah ada dipertahankan. Ditambahkan pemeriksaan kesiapan server tanpa mengungkap secret (`GET /api/roster-status`) serta pengayaan negara klub resmi melalui `/teams?id` dengan cache D1 30 hari, opsional karena kuota.
- ID, nama, nomor dan usia valid berasal dari penyedia, tidak digunakan untuk mengarang atribut/OVR, posisi scouting tepat, wajah, atau lisensi.
- Identitas skuad dari GET `/api/squads` kini dapat dipakai dalam **laga persahabatan 11v11 opsional**, dengan pilihan klub nyata vs klub nyata atau demo. Mode liga/karier offline tetap tidak berubah; pertandingan API tidak pernah dicatat sebagai hasil liga.
- Pengujian Node dan browser mencakup metadata, backoff, ketidaktersediaan key, keamanan konfigurasi, 22 atlet nyata pada mock, dan isolasi karier.
- **Aktivasi live masih memerlukan API_FOOTBALL_KEY pada secrets hosting, binding DB yang sudah dimigrasi, serta pengujian respons produksi.** Tes mock/CI hijau bukan bukti izin akses API produksi. Fase D masih ditunda, dan E3/E4 belum seluruhnya selesai.

Dokumentasi operator: [README.md](../../README.md). Tidak boleh mengklaim API telah live atau hasil tersinkron resmi sampai pemeriksaan produksi.

---



## E2 — Law 7 & 12: handball dan tambahan waktu (27 Desember 2026)

- [PR #40](https://github.com/gunawan043/hyperfootball/pull/40) `6ff55088`: kiper membedakan umpan kaki sengaja dari rekan, throw-in langsung, kontrol kaki, tangkapan tidak sah, serta kontak lengan yang dilaporkan mesin. **376/376 tes, build, Chromium/WebGL lulus.**
- [PR #41](https://github.com/gunawan043/hyperfootball/pull/41) `966a939b`: wasit mengumumkan tambahan waktu minimum dua babak terpisah dengan jam `45+N`/`90+N` dan kontrol LAB. **383/383 tes, build, Chromium/WebGL lulus.**
- Kedua PR sudah digabung ke `main`. Browser/CI setelah merge diverifikasi terpisah. API dan Fase D tetap ditunda. Belum ada deteksi handball 3D otomatis, kalkulasi menit cedera otomatis, atau seluruh aturan IFAB yang lengkap.

## E2 — Offside aktif Law 11 (27 Desember 2026)

[PR #43](https://github.com/gunawan043/hyperfootball/pull/43) telah diuji dan digabung ke `main` (commit `0c0cee2a`). Hasil: **390/390 unit tests**, build, dan browser/WebGL sukses. Sistem membedakan sentuhan bek yang sengaja dimainkan, deflection, penyelamatan dan gangguan aktif terhadap lawan; tendangan bebas tidak langsung ditempatkan pada lokasi keterlibatan. Penentuan otomatis dari fisika/animasi masih membutuhkan tahap berikutnya, jadi Law 11 **belum lengkap**. Rujukan resmi: https://www.theifab.com/laws/latest/offside/.

## E2 — aturan kiper, advantage, dan bola mati (27 Desember 2026)

**Sudah digabung ke `main`:** [PR #36](https://github.com/gunawan043/hyperfootball/pull/36) (`55fe53e1`) tentang kiper hand control dan pelanggaran delapan detik; [PR #37](https://github.com/gunawan043/hyperfootball/pull/37) (`fd352588`) tentang advantage sederhana dan recall tendangan bebas; [PR #38](https://github.com/gunawan043/hyperfootball/pull/38) (`0e5a4747`) tentang gol langsung dan sentuhan kedua dari bola mati. CI PR #38: **366/366 unit tests, build dan Chromium/WebGL lulus.** Ketiga PR terintegrasi tanpa mengganti game 5v5, tanpa API resmi, dan tanpa Fase D.

**Belum lengkap:** pelanggaran handball, back-pass ke kiper, offside aktif/deflection penuh, penundaan kartu saat advantage, injury time, prosedur penalti, VAR, keeper dan restart 2026/27 lainnya serta sistem wasit pertandingan penuh. Bagian ini harus diimplementasikan dan diuji sebelum 17 IFAB Laws dinyatakan selesai. Laporan rinci: [PHASE_E.md](../PHASE_E.md).

## Status integrasi Fase E — 27 Desember 2026

**Merged into `main`:** E2 restart/offside [PR #31](https://github.com/gunawan043/hyperfootball/pull/31) `1728988b`; E3 fixture/karier [PR #32](https://github.com/gunawan043/hyperfootball/pull/32) `50d01c95`; E4 lockstep coordinator offline [PR #33](https://github.com/gunawan043/hyperfootball/pull/33) `5b501aa8`; E3 penyimpanan/migrasi [PR #34](https://github.com/gunawan043/hyperfootball/pull/34) `b5e91f9e`.

Setiap PR lulus Node tests, build dan Chromium/WebGL smoke di branch masing-masing. Hitungan tes PR terakhir: 341/341 sebelum perubahan E4 digabung; CI pada head `main` harus diverifikasi terpisah. Tidak ada klaim fitur online multiplayer, karier penuh, seluruh aturan 11v11, aset berlisensi, atau situs publik yang sudah deploy. Rincian: [PHASE_E.md](../PHASE_E.md).

**Pekerjaan tertunda:** prioritas E2 adalah kualitas keputusan aturan/penjaga gawang/extra time dan AI 22 pemain; E3 memerlukan kontrak, gaji, scouting, transfer AI serta database; E4 memerlukan transport nyata dan server berotoritas; E1 memerlukan UI utama dan data asli setelah Fase B diaktifkan. Grafis Fase D serta API tetap ditunda.

## Prioritas awal — 26 Desember 2026

**Perubahan mandat:** Fase B/API live ditunda; Fase D (grafis) ditunda sampai API siap. Fase E aktif dengan modul 11v11 terpisah dari 5v5, PR #30 (`feat/phase-e-full-football-core`). Fase E **belum seluruhnya selesai**: E1–E3 masih prototipe, E4 sebatas lockstep/deteksi desync tanpa jaringan. Bukti implementasi, tes, browser, keterbatasan dan acceptance gate: [PHASE_E.md](../PHASE_E.md).


## Current integration verified — playable 2-human local match (26 December 2026)

**Main commit:** [`893bfe31`](https://github.com/gunawan043/hyperfootball/commit/893bfe314f93372a531850b4806f99b83ca02d44), squash merge of [PR #24](https://github.com/gunawan043/hyperfootball/pull/24). Latest browser-level acceptance passed on PR head `341e8889`.

- Mode selector: Single Player (one editor plus CPU opponent) vs Local Multiplayer (both teams separately edited on one screen).
- One shared keyboard with disjoint player-one WASD/J/K/Q/F and player-two arrows/U/I/O/P, plus separate sprint/close-control keys.
- Deterministic fixed-step home/away human commands, distinct player selections/charge/target, AI excludes both selected outfielders. Real pass/shot/tackle and replay implemented.
- **CI:** 293/293 tests and production build passed ([run 51962381373](https://github.com/gunawan043/hyperfootball/actions/runs/51962381373)). **Browser:** Chromium/WebGL 2P input/selection, pause, reset, training passed ([run 51962381391](https://github.com/gunawan043/hyperfootball/actions/runs/51962381391)).
- No claim of online multiplayer, shared network sessions, two-gamepad match controls, console PS5 deployment or measured 60 FPS on actual hardware.
- Follow-up: interpolate Player 2 shot charge in replay as optional state, regress legacy solo clips, and perform visual review against original Hyperfootball console-design criteria.

## Product-owner correction — Team Management per mode (26 December 2026)

**This decision supersedes earlier "both teams always" design mandates in the historical B0.3 and B0.4b reports below.** In **Single Player (one human against CPU)** display one full Team Management workspace for the human-controlled club. In future **Local Multiplayer (two humans)** display two independently editable workspaces side by side in one screen. Each workspace keeps its starting five on pitch markers **only** and its right-hand roster panel **bench-only**. Keyboard and mouse remain primary on PC, with optional controller support. At the time of this correction, the old UI always showed two team editors. **This historical status has now been superseded by integrated PR #22 (single-editor default) and PR #24 (playable two-human local one-keyboard 5v5).** The remaining work is ergonomic testing on physical hardware, multiple gamepads, and graphics QA; do not conflate local multiplayer with online multiplayer.

Acceptance requires explicit play mode, state ownership and input isolation per human, one/two correctly scoped editors, unchanged 5v5 participant counts, deterministic match/replay behavior, CI and browser visual evidence. Earlier passages below document historic decisions and should not override this section.

## Repository recovery

The main Hyperfootball 3D source is present on branch `main` in `gunawan043/hyperfootball` (including `src/main.js`, `src/match-simulation.js`, tests, and the DATA-02 Worker integration). This removes the prior blocker that the main game source was inaccessible.

## Verified in this PM session

- GitHub repository and `main` tree inspected; source modules and tests exist.
- The standalone `hyperfootball-v082-squad-console` package available in the session passed **18/18** Node tests and `npm run check` locally. This package is *not* the main-game repository and was **not** merged into `main`.
- The GitHub `main` tree was read through the connector; the full game test/build commands were **not** executed in this PM session.

## Next gates

1. Download/clone current `main` into an environment with Node 24 and install dependencies; run `npm ci`, `npm test`, `npm run build`.
2. Compare newer standalone squad-console logic with the existing DATA-02 Worker modules; only merge functional gaps, preserving D1, replay snapshots, player identities, and secret handling.
3. Confirm GAME-02 and VISUAL-01 changes with commits and tests before merging. WebGL visual acceptance remains separate from CPU tests.
4. Verify Site deployment before claiming a version is live.

Never commit `API_FOOTBALL_KEY` or assume missing player ratings are official FIFA/PES ratings.

## PM reconciliation checkpoint — 2026-12-26

- `main` at `bba82b2893ddab048e810d0743afc448c6697b87`: CI run [51929708959](https://github.com/gunawan043/hyperfootball/actions/runs/51929708959) confirmed 222/222 tests and production build.
- GAME-02 candidate `fd0bb2989c57d6268fcae08cd056e0cd4f8316ad`: CI run [51930127586](https://github.com/gunawan043/hyperfootball/actions/runs/51930127586) confirmed 230/230 tests and production build on the team branch. PM compared both files and confirmed the legacy movement body and helper match main exactly. Candidate staged on a separate PM branch, preserving main-only tests and avoiding changes to team branches. PM corrected secondary pressing so the outlet excludes the carrier and is reserved from other screening assignments; added two regression tests. Candidate CI and actual playtest remain gates before merge.
- DATA-02: main already has the D1 cache, fixed upstream club scope, refresh-on-request TTL, conflict protection and server-only endpoint. Do not merge standalone JSON store; autonomous scheduled refresh not established. Live configuration and deployment remain unverified.
- VISUAL-01: previous WebGL 2 SwiftShader run [51929837603](https://github.com/gunawan043/hyperfootball/actions/runs/51929837603) succeeded with artifacts; team is actively iterating on diagnostic evidence. Athlete-v2 variants and visual acceptance remain open. No release.
- This is a repository-side fallback record, not a claim that the original PM worktree or canonical coordination documents were accessed.

## Intake execution — 2026-12-26

- **GAME-02 integrated:** PR #6 was reviewed and squash-merged into `main` at `8cccd44688bfe3880b58f1fa22e47d83dc543250`. Reconciled the team's tactical planner with PM's pass-support helper, preserved manual passes, and included regression tests. The post-merge `main` CI run [51931367687](https://github.com/gunawan043/hyperfootball/actions/runs/51931367687) passed **237/237 tests** and `npm run build` on Node 24. This validates CPU behavior and packaging, **not** an interactive browser playtest or deployed Site.
- **DATA-02 staged for compatibility review:** PR #3 is a standalone JSON/cache reference, whereas `main` already implements API-Football sync through D1 Worker. Do not merge PR #3 as a wholesale replacement. Live API synchronization still requires securely configured server credentials and deployment verification.
- **VISUAL-01 not accepted:** PR #5 diagnostic remains unmerged. On [WebGL run 51930687046](https://github.com/gunawan043/hyperfootball/actions/runs/51930687046), Node tests/build passed but visual verification failed at the high-quality 22-athlete scenario: the reported measurement still listed **10 athletes**, with 4.7 FPS in headless software WebGL. The scenario mismatch must be fixed and repeated; screenshots and performance observations require review. Athlete-v2 head/hair variants must also be verified against the actual model before acceptance.
- No Site production release was performed in this intake.

## Phase A / Fase 1 — 2026-12-26

- Fase A1: PR [#7](https://github.com/gunawan043/hyperfootball/pull/7) merged to `main` as `7a9cdfa2884d7505230e6673ea801dde3035d755`. This adds a Playwright/Chromium WebGL2 browser smoke test exercising match start, clock, keyboard move/pass/switch, pause, reset, and training. GitHub Actions [51932364731](https://github.com/gunawan043/hyperfootball/actions/runs/51932364731) passed on reviewed PR head `7cb81a2`. Optional screenshot capture may time out under SwiftShader (reported for 02-match.png); do not treat this as verified visual acceptance.
- Fase A2: `docs/RELEASE_CHECKLIST.md` records release gates for Worker/D1 migration, secret-only API key, UI playtest and post-deploy revision verification. Existing `scripts/build-site.mjs` validates Worker static assets and unconfigured `/api/squads` at build time. Live public Site URL/endpoint could not be independently accessed in the PM session. **No production deployment was performed or verified.**
- Fase A3: Older DATA-02 and VISUAL-01 draft PRs remain reference/diagnostic contributions; game AI reconciled PR #6 already merged, and none of the standalone branches should overwrite `main` wholesale.
- The post-merge `main` CI and browser smoke are tracked in GitHub Actions; acceptance of current main requires their own green result, separate from the PR-head success.

## Phase 1 — deployment identity gate, 2026-12-26

- PR [#8](https://github.com/gunawan043/hyperfootball/pull/8) merged to main as `d3207652df7f6667939e0286a29e7cc1274f33d6`. The Worker now exposes a **no-store** `GET /api/version` with source revision and emits `X-Hyperfootball-Revision` on the HTML entrypoint. Revisions are restricted to hexadecimal Git commit identifiers; invalid values resolve to `unknown`. The build verifies both endpoints, and tests check sanitation and routing.
- Candidate branch CI [51933120466](https://github.com/gunawan043/hyperfootball/actions/runs/51933120466) passed **238/238 tests** and production build before merge. The main-commit CI and browser checks require independent confirmation; no assumption that the old public Site already runs this commit.
- The existing public Hyperfootball tab displayed the functional Matchday interface with label `PROTOTIPE 0.7.2`; that UI label **does not identify** the deployed Git revision. Independent public Site fetch via web access was unavailable. **No Site publish operation was performed.** On the next actual Site deployment, compare `/api/version` and the HTML header to the precise build revision before declaring a release.

## Phase B0.1 — Visual 5v5 formation board, 2026-12-26

- **Merged** PR [#9](https://github.com/gunawan043/hyperfootball/pull/9) into `main` at `40ef7a7e5e44ab9333aa495527d551e674e4dd5b`.
- Added an original pitch diagram to both home/away squad editor cards, five current match positions `GK/CB/LM/RM/ST`, name/shirt number/OVR or `—` from actual local catalog (no official EA/PES data claim), mouse/touch activation and focusable selectors, plus responsive styling.
- Four deterministic board model tests and browser regression for field focus + LM/RM exchange. **Reviewed PR head** `9b9f667`: [CI 51935264049](https://github.com/gunawan043/hyperfootball/actions/runs/51935264049) passed **242/242 tests** and build; [WebGL browser 51935264039](https://github.com/gunawan043/hyperfootball/actions/runs/51935264039) passed.
- **Still to do:** user-facing bench-to-field direct substitution, full tactics/formations, club league/category search and 11v11; these belong to B0.2–B0.4 and E. Existing site was **not deployed** by this merge.

## Phase B0.2 — direct bench substitutions, 2026-12-26

- **Merged:** PR [#10](https://github.com/gunawan043/hyperfootball/pull/10) into `main` as commit `6b3a61ebe475c2759f6eaf665d90e15c63d317c0`.
- In the 5v5 pre-match editor, a selected pitch position now shows eligible bench players and compatible starters to swap, with native select controls retained as an alternative. The active position is highlighted, keyboard/mouse/touch activation is supported, source OVR is displayed or `—` when unrated, and goalkeeper eligibility/duplicate-player prevention are checked before atomically replacing a draft lineup.
- Bench choices appear **immediately beneath the pitch** instead of after the fallback selectors, for a closer FIFA/PES-inspired editing flow while retaining an original Hyperfootball presentation.
- **Automated verification on merged commit:** [CI 51940238822](https://github.com/gunawan043/hyperfootball/actions/runs/51940238822) passed **250/250 Node tests** and production Worker build; [browser WebGL run 51940238756](https://github.com/gunawan043/hyperfootball/actions/runs/51940238756) passed bench substitution, LM/RM field swap, goalkeeper replacement, native control fallback, mouse/keyboard position activation, narrow mobile viewport, match controls, pause/reset and training. The browser run includes desktop/mobile formation screenshots as downloadable GitHub Actions artifacts.
- **Next:** B0.3 improve cohesive single-team editor/navigation and responsive bench visibility; B0.4 league/category club selection as source metadata allows; B1 provider compatibility. No 11v11 gameplay or licensed footballer imagery is claimed.
- **Deployment:** Not published to the older public Site from this PM session. GitHub merge and CI passing are not evidence of Site release.

## Phase B0.3 — two-team full-screen FC/PES-inspired management (2026-12-26)

**Integrated:** PR [#11](https://github.com/gunawan043/hyperfootball/pull/11) squash-merged to `main` at `3190ecdb263797397b818f856858d233d214b1d0`.

**Explicit UX correction from product owner:** do not show just one team. On widescreen, BOTH home and away formation workspaces are visible at once. Each workspace has a real 5v5 pitch on the **left**, starting players and substitutes on the **right**, not below. On a narrow phone, both teams remain in the editor but horizontal scrolling is needed to reach the side roster.

**New functional menus:** Clubs (search/choose), Lineup (starter + bench selection and swaps), Formation (currently supported 1-2-1 and lineup reset), Tactics (defensive/balanced/attacking affects supporting-player positions after kickoff protection), Roles (captain persisted and validated against active five), Players (source-grounded profile attributes), and Data (provider freshness, import/export). Native dropdowns remain a collapsed keyboard-accessible fallback. UI uses original CSS player silhouettes, not copyrighted game assets or player faces.

**Proof:** `main` [CI run 51942692940](https://github.com/gunawan043/hyperfootball/actions/runs/51942692940) **254/254 Node tests passed, Worker/Vite production build passed**. `main` [WebGL browser run 51942692909](https://github.com/gunawan043/hyperfootball/actions/runs/51942692909) **passed** actual Chromium/WebGL2 gameplay plus two-team layout, right-side starters/substitutes, menu actions, tactics/roles, keyboard/mouse controls, mobile scroll, pause/reset and training. Candidate screenshots are in the [browser run 51942296490 artifact](https://github.com/gunawan043/hyperfootball/actions/runs/51942296490), including 02-both-teams-desktop.png and 02-formation-mobile.png. Mobile roster requires a horizontal gesture, a usability gap worth improving.

**Limits:** This is a major management-screen milestone, **not** feature parity with FIFA/EA FC/PES: no 11v11 engine, licensed face scans, full formation editor, full instructions/set pieces, or accurate API-Football live squad verification. **No Site deployment was performed**; the public Site's current revision is not verified against this merge.

**Next:** prioritize B0.4 additional genuine 5v5 tactical formations (not visual-only mock choices), mobile access to the right-hand roster, deeper player instructions and club browsing, then DATA-02 provider integration and release deployment verification.


## Phase B0.3.2 — second FIFA/PES-inspired management iteration (2026-12-26)

**Merged:** PR [#12](https://github.com/gunawan043/hyperfootball/pull/12) at `01becd8173fc7da0c7eeb0009c6f7a4ae74b7bfa`.

**User-directed corrections implemented:** keep home and away visible simultaneously in one fullscreen editor; a pitch LEFT and a compact list of all starting players and substitutes RIGHT for **each** team. The original club crests, distinct CSS-only player portraits, source-grounded average OVR of the starting five (or `—` if any unavailable), positional fit indicators and console-like keyboard shortcuts supplement the existing seven action menus. Club search now has two independent panels, not a single shared query. Selection may begin from the bench or field. Mobile still needs horizontal scrolling to see the adjacent roster.

**Playable formations:** `1–2–1` (diamond), `2–1–1` (shield) and `1–1–2` (spear). Independent choices are validated, serialized into team match setup with backwards-compatible defaults, used to place both teams at kickoff and nudge ordinary off-ball positioning; the special manual pass/receiver corridor remains protected. Original engine still has exactly five players per team: GK/CB/LM/RM/ST.

**Verification:** [PR-head CI 51945006113](https://github.com/gunawan043/hyperfootball/actions/runs/51945006113) passed **260/260 Node tests** plus Worker/Vite production build. [Browser 51945006099](https://github.com/gunawan043/hyperfootball/actions/runs/51945006099) passed actual Chromium/WebGL2 two-team UI, independent club search, keyboard navigation, three formations, reserve-first substitutions, screen geometry, goalkeeper checks, mobile, match controls, pause/reset and training; `pageErrors: []`. Screenshots `02-management-open.png`, `02-formation-presets.png`, and `02-formation-mobile.png` available from [browser artifact](https://github.com/gunawan043/hyperfootball/actions/runs/51945006099/artifacts/17911345566). Some other optional screenshots timed out; their absence is documented, not masked. Post-merge main CI may create separate workflows.

**Open gaps:** no genuine 11v11 formations (4-2-2-2), complete EA FC/PES tactical instructions, licensed player faces/logos, comprehensive real league selection, real API-Football credentials, or confirmed public Site deployment. Continue with B0.4 data-grounded club/league navigation and mobile pane affordances, then B1/B2 integration/release gating. **The old public Site was not deployed from this session.**


## Phase B0.4a — source-grounded club discovery and mobile roster access (2026-12-26)

**Merged:** [PR #13](https://github.com/gunawan043/hyperfootball/pull/13) into `main` as commit `74387e3b4b7a2841a7899b9e95e4537783b4ba6e`.

**Delivered:** validated optional `country` and `league` labels in club catalogs, persisted through JSON imports, roster merges, exports and API-Football squad parsing **only if explicitly supplied by that source**. No automatic inference of a club's country, league, or affiliation; normal API-Football `players/squads` may omit competition metadata, so filter controls deliberately remain unavailable until a source provides it. Added Unicode-insensitive club search, independent home/away country and league dropdown filters, explicit missing-metadata fallback and filter reset. Maintained the two-team full-screen layout; on narrow phones, sticky **Lapangan / Daftar Pemain** controls jump to the right-hand player list without moving it below the pitch or hiding the opponent.

**Tests:** [PR-head CI run 51948266941](https://github.com/gunawan043/hyperfootball/actions/runs/51948266941) passed **266/266 Node tests** and production Worker/Vite build; [Playwright Chromium/WebGL2 run 51948266940](https://github.com/gunawan043/hyperfootball/actions/runs/51948266940) passed real JSON import of a synthetic country/league fixture, two independent filters, unknown-country fallback, mobile roster/pitch navigation, gameplay/pause/reset/training and zero browser page errors. Screenshot evidence in [browser artifact 17911618246](https://github.com/gunawan043/hyperfootball/actions/runs/51948266940/artifacts/17911618246) includes `02-competition-filters.png`, `02-management-open.png` and `02-mobile-roster.png`. Screenshots were inspected in this session.

**Limits and next gates:** The demo still has two fictional clubs; real international leagues or teams require a provider-delivered catalog. Existing WebGL match remains **5v5**, with three playable 5v5 formations and limited tactics. **B0.4b remains open** for additional player instructions, set-piece logic and further on-device playtesting. B1 provider compatibility and B2 API-Football deployment need separate review. This merge **does not publish or verify the older public Site**.


## Phase B0.4b — bench-only side panels and active 5v5 tactical controls (2026-12-26)

**Merged:** [PR #14](https://github.com/gunawan043/hyperfootball/pull/14) to `main` as commit `a70ca160f1d8d838ef7d9d2ea6bc6520eeb7e632`.

**Direct user correction:** the five starters must be visible **only on their formation pitch**. Each team's panel **to the RIGHT** now lists **substitutes only**, not duplicate starters. Both home/away formations stay simultaneously visible. A reserve can be selected first or a field position first; selecting two outfield markers swaps the starters in the pitch itself. Keeper-only GK eligibility remains enforced. CSS keeps narrow-phone pitch/bench navigation outside the scroll viewport.

**Additional B0.4b gameplay:** per-outfield-slot attack/defense instructions (forward/hold, press/hold) are validated, propagated to the match snapshot and applied to real off-ball steering. Roles can assign outfield corner and kick-in takers, which are validated and used by restart logic. Team changes, substitutions and resets update invalid assignments without inventing official EA/PES data. This remains 5v5, not a claim of comprehensive EA FC/PES game mechanics.

**Verification:** PR-head [CI 51953246008](https://github.com/gunawan043/hyperfootball/actions/runs/51953246008) passed **274/274 tests** and production build; [Chromium/WebGL2 51953245998](https://github.com/gunawan043/hyperfootball/actions/runs/51953245998) passed including the bench-only DOM assertion, keyboard/mouse, set-piece selections, gameplay and mobile navigation. An earlier WebGL candidate failed because the mobile switcher was obscured; corrected in `a696376` before accepting the final green run.

**Open:** full 11v11 football, proper FIFA/PES tactical depth, official player artwork, many real leagues/teams, and publication to the old public Site remain separate milestones. **GitHub integration does not mean Site deployment.**


## Phase B0.4b — bench-only right panels, real player instructions and set pieces (2026-12-26)

**Integrated:** [PR #14](https://github.com/gunawan043/hyperfootball/pull/14) merged into `main` as commit `a70ca160f1d8d838ef7d9d2ea6bc6520eeb7e632`.

**User correction resolved:** Both team areas remain visible simultaneously. The **only** starting players are the five field markers of each club; their right-side panels now list **only reserves**. All reserves remain visible, while an incompatible reserve is disabled after a slot is chosen. A reserve can be selected before the target marker or vice versa. Two outfield starters swap by selecting their two field markers directly, with no duplicated starters on the right. GK remains a protected keeper-only position. Focus returns to the pitch after a field swap; selections clear after successful substitutions/swaps.

**Gameplay:** Optional independent per-position `CB, LM, RM, ST` attacking and defensive instructions (advance/hold, press/hold) are validated, preserved in immutable match snapshots, applied to AI positions and never override a human-controlled carrier or protected pass receiver. Each team may assign corner and kick-in takers by roster player ID; in-match restarts use the corresponding current participant, with nearest-player fallback when unset. Role assignments invalidate safely when their player leaves the starting five. Historic setups remain compatible. This is actual 5v5 behavior, not a promise of FIFA/PES 11v11 or complete set-piece laws.

**Acceptance:** [PR-head CI 51953246008](https://github.com/gunawan043/hyperfootball/actions/runs/51953246008): **274/274 Node tests pass**, Worker/Vite build passes. [PR-head Chromium/WebGL2 51953245998](https://github.com/gunawan043/hyperfootball/actions/runs/51953245998): browser smoke passed after fixing the mobile scroll layer that obscured the Lapangan/Cadangan navigation. User-facing desktop screenshot of starter markers and reserve-only panels was inspected from earlier branch artifact; some optional screenshots on the latest WebGL runner timed out and should not be represented as present. No Javascript page errors were reported on the passing smoke.

**Remaining:** Real, complete league/player data needs source sync and licensed assets. 11v11, 4-2-2-2, penalties/fouls/offside, controller-native full UX, and more advanced player runs require future phases. No public Site deployment is claimed from this merge.
