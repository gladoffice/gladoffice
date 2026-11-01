// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Buka GladOffice',
  navAbout: 'Tentang',
  navPrivacy: 'Privasi',
  navLicenses: 'Lisensi',
  navStyles: 'Gaya',
  opensInNewTab: 'terbuka di tab baru',

  // Not found (404.html)
  notFoundTitle: 'Halaman tidak ditemukan',
  notFoundText:
    'Tidak ada apa pun di alamat ini. Tautan mungkin sudah tidak berlaku atau salah diketik.',

  // About
  aboutTitle: 'Tentang GladOffice',
  aboutDescription:
    'GladOffice adalah paket aplikasi perkantoran gratis yang berjalan di browser Anda, tanpa akun. File Anda tetap di perangkat Anda.',
  aboutIntro: 'GladOffice adalah paket aplikasi perkantoran gratis yang berjalan di browser Anda.',
  aboutApps:
    'Mencakup dokumen, spreadsheet, presentasi, PDF, desain, maket situs web dan aplikasi, serta kode dan teks.',
  aboutNoAccount: 'Tidak perlu akun.',
  aboutOffline: 'Berfungsi secara offline.',
  aboutLocal: 'File Anda tetap di perangkat Anda.',
  aboutFormats: 'Membuka dan menyimpan file Word, Excel, PowerPoint, dan PDF.',
  aboutAi: 'AI opsional dengan penyedia Anda sendiri.',
  versionHeading: 'Versi',
  version: 'Versi {version}',
  licensesPointer: 'Kode sumber, lisensi, dan izin: {licenses}.',
  connectorPointer:
    'Alat AI di komputer Anda, seperti Claude Code atau Codex, dapat bekerja di GladOffice melalui {connector}.',
  licenseLink: 'Lisensi',
  thirdPartyNotices: 'Pemberitahuan pihak ketiga',
  noticeLink: 'Pemberitahuan',
  converterText:
    'Konverter opsional membuka dan menyimpan file Office versi lama dan OpenDocument (doc, xls, ppt, odt, ods, odp, dan rtf) menggunakan LibreOffice, yang dibangun untuk WebAssembly dan berlisensi Mozilla Public License 2.0. Kode sumbernya: {libreoffice}. Perubahan kami terhadapnya dan skrip untuk membangunnya: {buildScripts}.',
  contactHeading: 'Kontak',
  contactText: 'Pertanyaan dan saran dapat dikirim ke {email}.',
  privacyPointer: 'Cara GladOffice menangani data Anda: {privacy}.',

  // Licences & credits
  licensesTitle: 'Lisensi & atribusi',
  licensesDescription:
    'Lisensi, izin, dan atribusi untuk GladOffice, pustakanya, serta karya yang Anda buat dengannya.',
  openSourceHeading: 'Sumber terbuka',
  openSourceText:
    'GladOffice bersumber terbuka dengan lisensi Apache-2.0: {license}. Kode sumber: {github}. Komponen pihak ketiga tetap menggunakan lisensinya masing-masing.',
  ownershipHeading: 'File Anda adalah milik Anda',
  ownershipText:
    'Dokumen dan karya lain yang Anda buat adalah milik Anda sendiri. Kami tidak mengklaim hak apa pun atasnya.',
  permissionHeading: 'Izin tambahan selain lisensi Apache-2.0',
  permissionText:
    'Selain lisensi MIT, dokumen, slide, situs, video, musik, dan karya lain yang Anda buat dengan template, gambar, ikon, musik, dan suara GladOffice dapat digunakan untuk tujuan apa pun, termasuk penggunaan komersial, tanpa atribusi dan tanpa menyertakan pemberitahuan lisensi apa pun.',
  permissionScope:
    'Izin ini berkaitan dengan karya Anda. Font dan komponen pihak ketiga tetap menggunakan lisensinya masing-masing.',
  templatesHeading: 'Template',
  templatesText: 'Template GladOffice dibuat oleh para kontributornya dengan bantuan AI.',
  templatesGallery:
    'Template situs web dalam koleksi TheGallery diadaptasi dari TheGallery karya Kyle Provost (lisensi MIT, hak cipta 2026 Kyle Provost), yang juga dibuat dengan bantuan AI. Semua template berlisensi MIT, dengan izin tambahan di atas untuk karya yang Anda buat dengannya.',
  picturesHeading: 'Gambar',
  picturesText:
    'Gambar GladOffice dibuat oleh para kontributornya dengan bantuan AI dan didedikasikan ke domain publik berdasarkan CC0 1.0 Universal.',
  picturesGallery:
    'Gambar dalam template situs web TheGallery diambil dari kode situs itu sendiri dan berlisensi MIT: TheGallery, hak cipta 2026 Kyle Provost. Terima kasih. Atribusi dan lisensi lengkapnya ada di {notice}.',
  iconsHeading: 'Ikon',
  iconsText:
    'Phosphor Icons adalah pustaka ikon pihak ketiga dengan lisensi MIT. Lisensi lengkapnya ada di {notices}.',
  fontsHeading: 'Font',
  fontsText:
    'Semua keluarga font yang disertakan dalam GladOffice berlisensi SIL Open Font License (OFL) atau Apache 2.0. Penyematannya dalam dokumen diperbolehkan. Nama Font yang Dicadangkan dan setiap penggantian nama lokal didokumentasikan dalam {notice} dan dalam lisensi font di {notices}. File font OFL tidak boleh dijual secara terpisah.',
  musicHeading: 'Musik dan suara',
  musicIntro:
    'Musik dan suara dalam GladOffice disimpan sebagai partitur atau parameter sintesis dalam kode, bukan sebagai rekaman.',
  musicScores:
    'File .gladmusic menyimpan data not: not, ritme, dan pilihan instrumen. File partitur untuk karya orisinal maupun karya klasik berlisensi CC0 1.0 Universal; lihat {scoreLicense}.',
  musicSources:
    'Partitur klasik berasal dari cetakan dalam domain publik dan hasil pengodean berlisensi CC0 atau dalam domain publik. Terima kasih kepada OpenScore, PDMX, Mutopia, dan sumber lain yang tercantum dalam {notice}.',
  musicSynth:
    'Suara dihasilkan di browser Anda oleh synthesizer GladOffice (kode berlisensi Apache-2.0). Suara instrumen berupa file parameter synthesizer tersebut, bagian dari perangkat lunak berlisensi Apache-2.0, yang disesuaikan dengan rekaman berlisensi CC0 atau dalam domain publik yang tidak disertakan. Sumbernya ada di {notice} dan {assets}.',
  musicEffects:
    'Efek suara dihasilkan oleh synthesizer dari parameter sintesis yang ditetapkan dalam kode (MIT). Sebagian parameter ini diperoleh dengan menganalisis rekaman referensi yang tidak disertakan; lihat “Sound effects analysed from recordings” dalam {assets}.',
  musicExports:
    'Musik dan suara yang Anda ekspor atau masukkan ke presentasi adalah karya Anda berdasarkan izin tambahan di atas. Ini mencakup MP3, WAV, FLAC, M4A, partitur PDF/PNG/SVG, dan video.',
  builtOnHeading: 'Komponen dasar dan kode sumber',
  builtOnIntro:
    'GladOffice terutama menggunakan mesin dan pustaka pihak ketiga berikut (di antara yang lainnya):',
  builtOnSvelte: 'Svelte (hampir seluruh antarmuka, kecuali Sheets);',
  builtOnText:
    'GenOffice oleh Mainfunc, Inc. (Genspark), Apache-2.0 (editor dokumen, serta mesin yang membaca, menulis, dan mengonversi file .docx, .xlsx, dan .pptx);',
  builtOnDocs: 'Tiptap dan ProseMirror (Docs);',
  builtOnSheets: 'Univer, React, IronCalc, dan Calamine (Sheets);',
  builtOnPdf: 'PDFium, PDF.js, pdf-lib, Tesseract, dan QuickJS (PDF);',
  builtOnCode: 'CodeMirror, marked, KaTeX, dan Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow dan tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz, dan Mediabunny (tata letak, font, dan video).',
  enginesText:
    'Lisensi dan atribusinya ada di {notices}; ucapan terima kasih lebih lanjut ada di {notice}.',
  mtxText:
    'Dekoder MicroType Express (MTX) berlisensi MPL-2.0. Kode sumbernya ada di repositori pada {mtx}.',
  trademarksHeading: 'Pernyataan',
  trademarksText:
    'GladOffice adalah proyek independen. Proyek ini tidak berafiliasi dengan Microsoft, Adobe, Genspark, atau perusahaan maupun organisasi lain mana pun. Word, Excel, PowerPoint, PDF, dan nama lain yang disebutkan adalah merek dagang milik pemiliknya masing-masing dan hanya digunakan untuk menjelaskan kompatibilitas format file.',
  sourceStatementText:
    'Proyek ini tidak pernah membongkar kode atau merekayasa balik perangkat lunak proprieter bersumber tertutup apa pun. Semua kode dan pustaka eksternal yang digunakannya bebas dan bersumber terbuka, dengan lisensi permisif (seperti MIT, Apache 2.0, dan BSD) atau lisensi copyleft lemah (MPL 2.0); proyek ini tidak menggunakan kode dengan lisensi copyleft kuat seperti GPL, AGPL, atau LGPL.',
  copyrightHeading: 'Masalah hak cipta',
  copyrightText:
    'Jika Anda memiliki masalah terkait hak cipta, silakan hubungi {email} dengan menyebutkan item dan perinciannya agar kami dapat menyelidikinya.',
  scoreLicenseLink: 'Lisensi partitur (CC0 1.0)',
  assetModificationsLink: 'Modifikasi aset',

  // Connector (connector.html)
  connectorTitle: 'Konektor GladOffice',
  connectorDescription:
    'Instal konektor GladOffice, program kecil yang memungkinkan alat AI di komputer Anda bekerja dengan GladOffice.',
  connectorIntro:
    'Alat AI di komputer Anda, seperti Claude Code, Codex, atau Cursor, bekerja dengan GladOffice melalui program kecil di komputer yang sama: konektor GladOffice. Halaman web atau ekstensi browser tidak dapat menjadi program tersebut, jadi Anda menginstalnya sekali, di luar browser.',
  connectorInstallHeading: 'Instal',
  connectorNode:
    'Konektor memerlukan Node.js 22.12 atau yang lebih baru. Jalankan perintah untuk sistem Anda di terminal: perintah ini menghubungkan browser dan alat AI Anda dalam satu langkah.',
  connectorMacLinux: 'macOS dan Linux',
  connectorWindows: 'Windows (PowerShell)',
  connectorDevelopers: 'Pengembang (npm)',
  connectorAfter:
    'Kemudian mulai ulang alat AI yang sudah berjalan agar dapat menemukan konektor, lalu pilih Coba lagi di ekstensi browser GladOffice.',
  connectorRemoveHeading: 'Hapus',
  connectorRemove: 'Untuk kembali memutus koneksi browser dan alat AI Anda, jalankan:',
  connectorReleases:
    'Skrip instalasi merupakan bagian dari setiap rilis GladOffice ({releases}). Skrip tersebut memeriksa keberadaan Node.js, lalu menjalankan perintah penyiapan di atas.',
  copy: 'Salin',
  copied: 'Disalin',

  // Privacy
  privacyTitle: 'Privasi',
  privacyDescription:
    'GladOffice tidak mengumpulkan apa pun tentang Anda. Dokumen Anda tidak pernah meninggalkan perangkat Anda.',
  privacyIntro:
    'GladOffice berjalan di browser Anda. Kami tidak mengumpulkan apa pun tentang Anda, dan dokumen Anda tidak pernah meninggalkan perangkat Anda.',
  noneHeading: 'Yang tidak kami miliki',
  noneAnalytics: 'Tidak ada analitik atau statistik dalam bentuk apa pun.',
  noneTracking: 'Tidak ada iklan maupun pelacakan oleh plugin media sosial.',
  noneAccounts: 'Tidak ada akun.',
  noneCookies:
    'Tidak ada cookie atau data sejenis yang dikirim ke server. Hal yang disimpan GladOffice di browser Anda (pengaturan seperti bahasa dan tema, file terbaru, salinan pemulihan) hanya ada agar aplikasi dapat berfungsi: semuanya tetap di browser Anda, tidak pernah disinkronkan antarperangkat, dan dihapus saat Anda menghapus data browser untuk situs ini. Situs ini sendiri bersifat statis; aplikasi berjalan secara lokal di browser Anda.',
  noneFonts:
    'Tidak ada font eksternal. Semua font dihosting di domain kami sendiri; kami tidak menggunakan Google Fonts atau layanan font lainnya.',
  noneResources:
    'Tidak ada sumber daya eksternal. Template dan file lain dihosting di domain kami sendiri; kami tidak melakukan hotlink atau menyematkan konten dari situs lain.',
  documentsHeading: 'Dokumen Anda',
  documentsText:
    'Dokumen yang Anda buka, buat, dan edit tidak pernah meninggalkan perangkat Anda. Penyimpanan browser Anda (IndexedDB) menyimpan daftar file terbaru dan salinan pemulihan yang melindungi pekerjaan yang belum disimpan. Cache offline hanya menyimpan aplikasi, template, dan font, tidak pernah menyimpan dokumen Anda.',
  aiHeading: 'AI',
  aiText:
    'AI nonaktif secara default. Hanya setelah Anda mengonfigurasi penyedia AI Anda sendiri dan menekan Kirim, konten dikirim langsung dari browser Anda ke penyedia tersebut, berdasarkan kebijakan privasinya. Tidak ada server kami sebagai perantara, dan kunci Anda tetap di perangkat Anda.',
  externalHeading: 'Konten eksternal dalam dokumen',
  externalText:
    'Gambar yang ditautkan dokumen dari situs lain tidak dimuat: GladOffice menampilkan placeholder atau tautan sebagai gantinya, sehingga membuka dokumen tidak pernah menghubungi situs lain.',
  logsHeading: 'Log server',
  logsText:
    'Situs ini berupa halaman statis yang dihosting di Cloudflare; kami tidak menjalankan server sendiri dan tidak menyimpan log akses. Untuk mengirimkan halaman dan memblokir serangan, Cloudflare memproses detail teknis setiap kunjungan (seperti alamat IP dan detail browser, serta cookie keamanan jika diperlukan) berdasarkan {cloudflarePolicy}, bukan di bawah kendali kami. Kami telah menonaktifkan setiap fitur statistik opsional Cloudflare (seperti Web Analytics dan informasi performa browser), dan halaman kami tidak memuat skrip analitik dalam bentuk apa pun; dasbor hanya menampilkan jumlah total bawaan platform, tidak pernah menampilkan pengunjung individual.',
  cloudflarePolicy: 'kebijakan privasinya sendiri',
  logsOtherSites:
    'Situs kami lainnya di bawah gladoffice.com (situs template, tmpl…; situs font, font…; situs gambar, img…) dan file konverter dokumen dihosting dengan cara yang sama.',
  extensionHeading: 'Ekstensi browser dan alat AI di komputer Anda',
  extensionText:
    'Ekstensi browser GladOffice bersifat opsional. Ekstensi ini hanya berjalan di gladoffice.com, meminta satu izin (untuk berkomunikasi dengan program di komputer Anda), tidak mengumpulkan apa pun, dan tidak mengirim apa pun ke internet. Ekstensi ini hanya meneruskan pesan antara halaman GladOffice dan alat baris perintah GladOffice di komputer Anda, yang memungkinkan alat AI yang Anda jalankan sendiri membaca dan mengedit dokumen yang terbuka di halaman. Tidak ada koneksi yang dibuat sampai Anda mengizinkannya di halaman; selama alat terhubung, halaman menunjukkan hal itu, dan Anda dapat memutus koneksi kapan saja. Aplikasi desktop menerima koneksi yang sama, hanya dari komputer Anda sendiri. Apa yang diteruskan alat tersebut ke penyedia AI yang digunakannya bergantung pada alat dan penyedia tersebut.',
  desktopHeading: 'Aplikasi desktop dan seluler, baris perintah',
  desktopText:
    'Aplikasi desktop dan seluler serta alat baris perintah tidak mengumpulkan apa pun. Di dalam aplikasi, AI bekerja seperti yang dijelaskan di atas, kecuali bahwa permintaan dikirim dari aplikasi, bukan dari browser, dan kunci yang Anda pilih untuk diingat disimpan di penyimpanan aman sistem. Alat baris perintah tidak membuat permintaan jaringan sendiri.',
  changesHeading: 'Perubahan',
  changesText: 'Saat halaman ini berubah, kami memperbarui tanggal di bagian akhirnya.',
  questionsHeading: 'Saran dan pertanyaan',
  questionsText:
    'Saran dan pertanyaan dapat disampaikan sebagai isu dan diskusi di GitHub ({github}) atau melalui email ke {email}.',
  updated: 'Terakhir diperbarui: {date}',
} satisfies SiteStrings
