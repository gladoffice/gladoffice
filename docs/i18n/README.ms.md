<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Suit pejabat dalam pelayar yang mengutamakan penggunaan setempat, untuk dokumen, hamparan elektronik, persembahan, PDF, Markdown dan HTML. Halaman utama terus membuka ruang kerja. Akaun, pelayan aplikasi, iklan dan analitik tidak diperlukan. AI adalah pilihan dan menggunakan kunci yang anda berikan terus kepada penyedia pilihan anda.

Berasaskan GenOffice oleh Mainfunc, Inc., di bawah Apache-2.0. Sejarah asal dikekalkan melalui remote `upstream`; lihat UPSTREAM.md untuk versi asas yang tepat.

## Menyediakan persekitaran pembangunan

Untuk klon pantas, `git clone --filter=blob:none https://github.com/gladoffice/gladoffice` memuat turun fail daripada commit yang lebih lama hanya apabila sesuatu arahan memerlukannya.

Selepas mengklon, dan sekali lagi selepas setiap pull, jalankan kedua-dua arahan dari akar repositori:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git tidak menyimpan imej templat dan fon yang dihoskan (packs.json mengikatnya pada pek dalam keluaran `assets-*` daripada repositori [gladoffice/assets](https://github.com/gladoffice/assets)), jadi `bun install` sahaja menyebabkannya tiada dan binaan berhenti dengan ralat. Pengambilan pertama memuat turun kira-kira 8.5 GB; klon dan worktree lain pada mesin yang sama menggunakan semula pek yang telah dimuat turun. Selepas itu, `bun run dev` memulakan pelayan pembangunan.

## Membina pada Ubuntu

Gunakan Node 22.12+ (24 disyorkan), Bun 1.4+, Rust stabil, sasaran wasm32 dan wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

Laman statik dihasilkan ke `dist/`. Sediakan laman melalui pelayan HTTP; membuka index.html sebagai fail tidak menyediakan API modul dan service worker yang diperlukan. Penggunaan produksi memerlukan HTTPS. Lihat apps/web/STATIC-HOSTING.md untuk konfigurasi cache, MIME dan pengepala. Tiada laman web dilancarkan dalam tugasan projek ini.

## Fail dan privasi

Buka fail setempat atau seret fail ke dalam suit. File System Access pelayar digunakan jika disokong; Firefox/Safari menggunakan pemilihan fail dan muat turun secara nyata sebagai kaedah sandaran. Dokumen terkini, tetapan dan syot kilat pemulihan menggunakan IndexedDB setempat dalam pelayar. Storan pelayar mungkin dipadamkan atau dihadkan oleh kuota, jadi simpan salinan muat turun dokumen penting. Penggunaan luar talian memerlukan aset telah dimuatkan dan dicache terlebih dahulu; pembukaan pertama sesuatu editor memerlukan asetnya.

Secara lalai, kunci AI disimpan dalam memori sahaja dan boleh diingati secara setempat melalui pilihan yang nyata. Kunci tidak pernah dihantar ke pelayan GladOffice. Penyedia yang dipilih menerima kandungan yang anda hantar dan mungkin mengenakan caj penggunaan API. Dasar CORS pelayar atau penyedia mungkin menghalang sesetengah titik akhir tersuai. Jangan dedahkan kunci anda pada hos yang tidak dipercayai.

## Pengesahan dan batasan

Ini ialah proses pemindahan yang masih berjalan, tanpa jaminan kesetaraan penuh dalam pelayar. Baca docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md dan README web setiap editor untuk ukuran serta ciri natif yang dinyatakan tidak disokong. Laporan serah tugas akhir membezakan semakan yang lulus, gagal dan belum dijalankan. Kod sumber dan ujian natif sedia ada boleh dikekalkan untuk perbandingan di luar graf binaan pelayar yang dikuatkuasakan; Electron, CLI natif, perkhidmatan kemas kini dan kod perusahaan bukan kebergantungan web.

    bun run check:web
    bun run test:e2e:web

Pelayar yang disokong Playwright dan kebergantungan sistem Linux mesti dipasang pada mesin ujian. Jalankan `bunx playwright install --with-deps chromium firefox webkit` sebelum set ujian tiga pelayar. Jangan anggap ketiadaan pelayar sebagai ujian yang lulus.

## Pelesenan

Kod GladOffice, termasuk kod sumber yang berasal daripada upstream, dilesenkan di bawah Apache-2.0 (LICENSE), dan fail upstream yang diubah ditandakan. Templat (`packages/templates`) menggunakan lesen MIT; gambar dan skor dalam pustaka muzik menggunakan CC0-1.0; teks yang hanya dipaparkan di laman web menggunakan CC BY-SA 4.0, dan prompt yang disediakan untuk disalin menggunakan CC0-1.0. Fon, pustaka dan salinan kod pihak ketiga yang disertakan mengekalkan hak cipta serta lesen masing-masing. NOTICE.md dan notis pihak ketiga yang dijana disertakan bersama pengedaran statik. Direktori perusahaan `ee/` telah dibuang. Atribusi undang-undang dan asal upstream yang tepat dikekalkan walaupun menyebut nama projek asal.
