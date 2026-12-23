<!-- SPDX-License-Identifier: Apache-2.0 -->

# GladOffice

Paket aplikasi perkantoran di browser yang mengutamakan penggunaan lokal, untuk dokumen, lembar kerja, presentasi, PDF, Markdown, dan HTML. Halaman utama langsung membuka lingkungan kerja. Akun, server aplikasi, iklan, dan analitik tidak diperlukan. AI bersifat opsional dan menggunakan kunci yang Anda berikan langsung kepada penyedia pilihan Anda.

Berbasis GenOffice oleh Mainfunc, Inc., dengan lisensi Apache-2.0. Riwayat asli dipertahankan melalui remote `upstream`; lihat UPSTREAM.md untuk versi dasar yang tepat.

## Menyiapkan lingkungan pengembangan

Untuk klon cepat, `git clone --filter=blob:none https://github.com/gladoffice/gladoffice` mengambil file dari commit lama hanya saat sebuah perintah membutuhkannya.

Setelah mengkloning, dan lagi setelah setiap pull, jalankan kedua perintah ini dari root repositori:

    bun install            # dependencies
    bun run assets:fetch   # template pictures and hosted fonts

Git tidak menyimpan gambar template dan font yang di-host (packs.json menyematkannya ke paket pada rilis `assets-*` di repositori [gladoffice/assets](https://github.com/gladoffice/assets)), sehingga `bun install` saja membuatnya hilang dan proses build berhenti dengan kesalahan. Pengambilan pertama mengunduh sekitar 8,5 GB; klon dan worktree lain di mesin yang sama memakai ulang paket yang sudah diunduh. Setelah itu, `bun run dev` menjalankan server pengembangan.

## Membangun di Ubuntu

Gunakan Node 22.15+ (24 disarankan), Bun 1.4+, Rust stabil, target wasm32, dan wasm-bindgen-cli 0.2.114:

    bun install --frozen-lockfile --ignore-scripts
    rustup target add wasm32-unknown-unknown
    cargo install wasm-bindgen-cli --version 0.2.114 --locked
    NODE_OPTIONS=--max-old-space-size=4096 bun run build

Situs statis dihasilkan ke `dist/`. Sajikan melalui server HTTP; membuka index.html sebagai file tidak menyediakan API modul dan service worker yang diperlukan. Produksi memerlukan HTTPS. Lihat apps/web/STATIC-HOSTING.md untuk konfigurasi cache, MIME, dan header. Tidak ada situs web yang diterapkan dalam tugas proyek ini.

## File dan privasi

Buka file lokal atau seret ke dalam paket aplikasi. File System Access browser digunakan jika didukung; Firefox/Safari beralih ke pemilihan file dan pengunduhan eksplisit. Dokumen terbaru, pengaturan, dan snapshot pemulihan menggunakan IndexedDB lokal di browser. Penyimpanan browser dapat dihapus atau dibatasi kuota, jadi simpan salinan unduhan dokumen penting. Penggunaan offline mengharuskan aset sudah dimuat dan di-cache sebelumnya; membuka editor untuk pertama kalinya membutuhkan aset editor tersebut.

Secara bawaan, kunci AI hanya disimpan dalam memori dan dapat diingat secara lokal jika dipilih secara eksplisit. Kunci tidak pernah dikirim ke server GladOffice. Penyedia yang dipilih menerima konten yang Anda kirim dan dapat mengenakan biaya penggunaan API. Kebijakan CORS browser atau penyedia dapat menghalangi beberapa endpoint khusus. Jangan mengekspos kunci Anda pada host yang tidak tepercaya.

## Verifikasi dan keterbatasan

Ini adalah proses porting yang masih berlangsung, tanpa jaminan kesetaraan penuh di browser. Baca docs/perf.md, packages/platform/VERIFY.md, apps/web/README.md, dan README web setiap editor untuk pengukuran serta fitur native yang secara eksplisit tidak didukung. Laporan serah terima akhir membedakan pemeriksaan yang lulus, gagal, dan belum dijalankan. Kode sumber dan pengujian native yang ada dapat dipertahankan untuk perbandingan di luar graf build browser yang diwajibkan; Electron, CLI native, layanan pembaruan, dan kode enterprise bukan dependensi web.

    bun run check:web
    bun run test:e2e:web

Browser yang didukung Playwright dan dependensi sistem Linux harus terpasang pada mesin pengujian. Jalankan `bunx playwright install --with-deps chromium firefox webkit` sebelum rangkaian pengujian tiga browser. Jangan menganggap browser yang tidak tersedia sebagai pengujian yang lulus.

## Lisensi

Kode GladOffice, termasuk kode sumber turunan upstream, menggunakan lisensi Apache-2.0 (LICENSE), dan file upstream yang diubah diberi tanda. Templat (`packages/templates`) menggunakan lisensi MIT; gambar dan partitur di pustaka musik menggunakan CC0-1.0; teks yang hanya muncul di situs web menggunakan CC BY-SA 4.0, dan prompt yang disediakan untuk disalin menggunakan CC0-1.0. Font, pustaka, dan salinan kode pihak ketiga yang disertakan tetap memiliki hak cipta dan lisensi masing-masing. NOTICE.md dan pemberitahuan pihak ketiga yang dihasilkan menyertai distribusi statis. Direktori enterprise `ee/` dihapus. Atribusi hukum dan asal upstream yang tepat dipertahankan meskipun menyebut nama proyek asli.
