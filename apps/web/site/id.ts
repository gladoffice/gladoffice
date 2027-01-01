// SPDX-License-Identifier: Apache-2.0
import type { SiteStrings } from './en'

export default {
  // shared
  openApp: 'Buka {brand}',
  navAbout: 'Tentang',
  navPrivacy: 'Privasi',
  navLicenses: 'Lisensi',
  navStyles: 'Gaya',
  navHelp: 'Bantuan',
  navDocs: 'Dokumentasi pengembang',
  opensInNewTab: 'terbuka di tab baru',

  // Not found (404.html)
  notFoundTitle: 'Halaman tidak ditemukan',
  notFoundText:
    'Tidak ada apa pun di alamat ini. Tautan mungkin sudah tidak berlaku atau salah diketik.',

  // About
  aboutTitle: 'Tentang {brand}',
  aboutDescription:
    'Apa itu aplikasi ini dan apa kegunaannya, versi mana yang sedang online, di mana kode sumber dan lisensinya, serta cara menghubungi kami.',
  aboutIntro:
    '{brand} adalah paket aplikasi perkantoran gratis dan bersumber terbuka untuk browser dan desktop.',
  aboutApps:
    'Tersedia alat untuk dokumen, spreadsheet, presentasi, PDF, desain, maket situs web dan aplikasi, video, gambar, gambar vektor, musik, audio, serta kode dan teks.',
  aboutNoAccount: 'Tanpa akun dan tanpa pelacakan.',
  aboutOffline: 'Berfungsi secara offline.',
  aboutLocal: 'File Anda tetap di perangkat Anda.',
  aboutFormats: 'Membuka dan menyimpan file Word, Excel, PowerPoint, dan PDF.',
  aboutAi:
    'AI opsional dengan penyedia Anda sendiri. Pengenalan teks, penghapusan latar belakang, penghapusan objek, dan konversi teks ke suara berjalan di perangkat Anda.',
  versionHeading: 'Versi',
  version: 'Versi {version}',
  licensesPointer: 'Kode sumber, lisensi, dan izin: {licenses}.',
  footerLicence: 'Teks {text} · Gambar {pictures} · Kode {code}',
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
    'GladOffice adalah perangkat lunak sumber terbuka yang dilisensikan berdasarkan Apache License 2.0 ({license}). Kode sumber tersedia di {github}. Komponen pihak ketiga tetap menggunakan lisensinya masing-masing.',
  ownershipHeading: 'File Anda adalah milik Anda',
  ownershipText:
    'Dokumen dan karya lain yang Anda buat adalah milik Anda sendiri. Kami tidak mengklaim hak apa pun atasnya.',
  permissionHeading: 'Izin tambahan untuk karya Anda',
  permissionText:
    'Selain itu, dokumen, slide, situs web, video, musik, dan karya lain yang Anda buat dengan template, gambar, ikon, musik, dan suara GladOffice dapat digunakan untuk tujuan apa pun, termasuk tujuan komersial, tanpa atribusi dan tanpa perlu menyertakan pemberitahuan lisensi.',
  permissionScope:
    'Izin ini berkaitan dengan karya Anda. Font dan komponen pihak ketiga tetap menggunakan lisensinya masing-masing.',
  templatesHeading: 'Template',
  templatesText: 'Template GladOffice dibuat oleh para kontributornya dengan bantuan AI.',
  websiteTextHeading: 'Teks situs web dan prompt',
  websiteText:
    'Teks yang hanya dimuat di situs web GladOffice, yaitu deskripsi gaya di situs Gaya dan artikel di situs Bantuan, menggunakan lisensi {ccBySa}. Teks yang juga disertakan dalam aplikasi atau alat baris perintah, seperti panduan AI dan bantuan dalam aplikasi, menggunakan Lisensi Apache 2.0, sama dengan kodenya.',
  promptsText:
    'Prompt yang dapat Anda salin dari situs Gaya dan aplikasi didedikasikan ke domain publik berdasarkan {cc0}.',
  promptsCheck:
    'Periksa hasil yang dibuat AI dari prompt sebelum menggunakannya, termasuk apakah hasil tersebut melanggar hak orang lain.',
  picturesHeading: 'Gambar',
  picturesText:
    'Gambar GladOffice dibuat oleh para kontributornya dengan bantuan AI dan didedikasikan ke domain publik berdasarkan CC0 1.0 Universal.',
  illustrationsText:
    'Sebagian karakter dalam pustaka aset SVG adalah gambar dari empat set ilustrasi yang didedikasikan ke domain publik berdasarkan CC0 1.0. Keempat set itu adalah Humaaans dan Open Peeps karya Pablo Stanley, serta Toon Characters 1 dan Shape Characters karya Kenney. Terima kasih kepada para pembuatnya. Untuk GladOffice, gambar-gambar tersebut dipotong ulang menjadi bagian-bagian terpisah dan dipasangi rig untuk animasi. Karakter Open Peeps diwarnai dengan palet resmi set tersebut. Sumber setiap gambar tercantum di {assets}.',
  iconsHeading: 'Ikon',
  iconLibrariesText:
    'Ikon berasal dari pustaka ikon pihak ketiga: Phosphor Icons, Octicons, dan Fluent UI System Icons dengan lisensi MIT, serta Lucide dengan lisensi ISC. Lisensi lengkapnya ada di {notices}.',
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
    'Suara dihasilkan di browser Anda oleh synthesizer GladOffice (kode berlisensi Apache-2.0). Suara instrumen berupa file parameter synthesizer yang menjadi bagian dari perangkat lunak berlisensi Apache-2.0. Parameter ini disesuaikan dengan rekaman berlisensi CC0 atau rekaman dalam domain publik. Rekaman tersebut tidak disertakan. Sumbernya ada di {notice} dan {assets}.',
  musicEffects:
    'Efek suara dihasilkan oleh synthesizer dari parameter sintesis yang ditetapkan dalam kode (Apache-2.0). Sebagian parameter ini diperoleh dengan menganalisis rekaman referensi yang tidak disertakan. Lihat bagian “Sound effects analysed from recordings” dalam {assets}.',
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
  builtOnPdf:
    'PDFium, PDF.js, pdf-lib, Tesseract, dan QuickJS (PDF; Tesseract juga mengenali teks dalam gambar);',
  builtOnCode: 'CodeMirror, marked, KaTeX, dan Mermaid (Code & Text);',
  builtOnMusic: 'VexFlow dan tonal (Music);',
  builtOnLayout: 'Pretext, opentype.js, HarfBuzz, dan Mediabunny (tata letak, font, dan video).',
  builtOn3d: 'three.js (model dan adegan 3D).',
  builtOnPictures:
    'ONNX Runtime, U²-Net (untuk menghapus latar belakang gambar), dan MI-GAN (untuk menghapus objek dan noda; MI-GAN dilatih dengan set data Places2 yang disediakan oleh pembuatnya untuk penelitian akademis dan pendidikan);',
  builtOnUpscale:
    'Real-ESRGAN (untuk memperbesar gambar; pembuatnya melatih model ini dengan kumpulan gambar DF2K dan OST. DIV2K, bagian dari DF2K, “disediakan hanya untuk keperluan penelitian akademis”);',
  builtOnSpeech:
    'Kokoro, CMUdict, jieba, dan pypinyin (teks ke suara luring; data pelatihan suara Mandarin Kokoro dilisensikan dari LongMaoData).',
  builtOnSpeechToText: 'Whisper, Silero VAD, dan OpenCC (ucapan ke teks secara offline);',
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
    'Tidak ada cookie atau data sejenis yang dikirim ke server. GladOffice menyimpan data di browser Anda hanya agar aplikasi dapat berfungsi. Data ini mencakup pengaturan, seperti bahasa, tema, dan nama yang Anda masukkan untuk komentar, serta daftar file terbaru dan salinan pemulihan. Semuanya tetap di browser Anda, tidak pernah disinkronkan antarperangkat, dan dihapus saat Anda menghapus data browser untuk situs ini. Di Pengaturan, Anda dapat mengekspor pengaturan ke file, dengan atau tanpa dokumen yang tersimpan di browser, lalu mengimpornya kembali. File tetap di lokasi tempat Anda menyimpannya, dan kunci penyedia AI tidak pernah diekspor. Situs ini bersifat statis; aplikasi berjalan secara lokal di browser Anda.',
  noneFonts:
    'Tidak ada font eksternal. Semua font dihosting di domain kami sendiri; kami tidak menggunakan Google Fonts atau layanan font lainnya.',
  noneResources:
    'Tidak ada sumber daya eksternal. Template dan file lain dihosting di domain kami sendiri; kami tidak melakukan hotlink atau menyematkan konten dari situs lain.',
  documentsHeading: 'Dokumen Anda',
  documentsText:
    'Dokumen yang Anda buka, buat, dan edit tidak pernah meninggalkan perangkat Anda. Selain yang dikirim ke penyedia AI (di bawah), ada tiga pengecualian, dan semuanya Anda sendiri yang memulai. Saat situs web lain mengirim file ke GladOffice dan Anda setuju untuk membukanya, menyimpan akan mengirim kembali file yang sudah diedit ke situs web tersebut. Fitur Kendali via ponsel pada aplikasi desktop mengirim slide dan catatan pembicara Anda ke ponsel melalui jaringan lokal, tanpa enkripsi. Saat Anda memublikasikan situs web, filenya dikirim ke layanan yang Anda pilih (di bawah).Penyimpanan browser Anda (IndexedDB) menyimpan daftar file terbaru dan salinan pemulihan untuk melindungi pekerjaan yang belum Anda simpan. Cache luring hanya berisi aplikasi dan file yang diunduh aplikasi dari situs kami sendiri (templat, gambar, musik, dan font, serta konverter, data pengenalan teks, model AI, dan suara setelah Anda menggunakannya), bukan dokumen Anda.',
  aiHeading: 'AI',
  aiText:
    'AI nonaktif secara bawaan. Setelah Anda mengonfigurasi penyedia AI sendiri, konten dikirim ke penyedia tersebut, langsung dari browser Anda, hanya saat Anda menekan Kirim atau memulai perintah AI, seperti Terjemahkan dokumen, Periksa ejaan, atau Buat gambar. Uji koneksi dan Gunakan pengaturan ini mengirim tes singkat. Tidak ada server kami sebagai perantara, dan kunci Anda tetap di perangkat Anda. Pengenalan teks, pengenalan ucapan, penghapusan latar belakang, penghapusan objek dengan AI, Perbesar dan sempurnakan secara cerdas, Pengurangan derau cerdas, dan konversi teks ke suara tidak memerlukan penyedia: semuanya berjalan di perangkat Anda dengan model dan data yang diunduh dari situs kami sendiri saat pertama kali digunakan, dan data yang diproses tetap di perangkat Anda.',
  externalHeading: 'Konten eksternal dalam dokumen',
  externalText:
    'Aplikasi tidak memuat gambar dari situs lain yang ditautkan di dalam dokumen. GladOffice menampilkan penanda tempat atau tautan sebagai gantinya. Jadi, membuka dokumen tidak mengirim permintaan ke situs lain. Konten sematan yang Anda tambahkan sendiri di Design, Website & App, dan Slides, seperti video atau peta, hanya dimuat dari situs asalnya setelah Anda menekan Pratinjau. Situs yang Anda ekspor memuatnya seperti biasa. Saat Anda menandatangani dokumen dengan stempel waktu, hanya sidik jari tanda tangan yang dikirim ke server stempel waktu yang Anda tentukan.',
  publishHeading: 'Memublikasikan situs web',
  publishText:
    'Saat Anda menekan Publikasikan, GladOffice mengirim file situs web dan token akses atau data masuk Anda langsung dari perangkat Anda ke layanan yang Anda pilih, Cloudflare atau GitHub, dan tidak ke pihak lain. Saat Anda menekan Masuk, atau membuka atau menyimpan artikel situs web yang sudah dipublikasikan, GladOffice juga berkomunikasi langsung dengan layanan tersebut. Selain itu, tidak ada yang dikirim sebelum Anda menekan Publikasikan. Siapa pun dapat membuka situs yang sudah dipublikasikan, dan semua orang dapat melihat file di repositori publik.',
  publishToken:
    'Token atau data masuk tidak pernah menjadi bagian dari dokumen atau cadangan pengaturan. Di aplikasi desktop, data tersebut disimpan di keychain sistem Anda atau, jika tidak ada, hanya sampai Anda menutup aplikasi; baris perintah menyimpan data masuknya dalam file yang hanya bisa Anda baca. Di aplikasi web, yang hanya memublikasikan ke GitHub, token disimpan di memori sampai Anda menutup atau memuat ulang halaman atau, jika Anda memilih untuk mengingatnya, disimpan tanpa enkripsi di browser ini sampai Anda menghapus data situs. Lupakan token atau Keluar menghapusnya kapan saja.',
  publishKept:
    'Dokumen mengingat letak situs web: untuk Cloudflare berupa akun, nama, dan alamat, untuk GitHub berupa repositori, cabang, dan folder. Repositori juga menyimpan ID internal dokumen dan daftar file situs web.',
  logsHeading: 'Log server',
  logsText:
    'Situs ini berupa halaman statis yang dihosting di Cloudflare; kami tidak menjalankan server sendiri dan tidak menyimpan log akses. Untuk mengirimkan halaman dan memblokir serangan, Cloudflare memproses detail teknis setiap kunjungan (seperti alamat IP dan detail browser, serta cookie keamanan jika diperlukan) berdasarkan {cloudflarePolicy}, bukan di bawah kendali kami. Kami telah menonaktifkan setiap fitur statistik opsional Cloudflare (seperti Web Analytics dan informasi performa browser), dan halaman kami tidak memuat skrip analitik dalam bentuk apa pun; dasbor hanya menampilkan jumlah total bawaan platform, tidak pernah menampilkan pengunjung individual.',
  cloudflarePolicy: 'kebijakan privasinya sendiri',
  logsOtherSites:
    'Situs kami yang lain di bawah gladoffice.com (situs templat, tmpl…; situs font, font…; situs gambar, img…; gambar situs gaya, thumb… dan preview…; repositori paket aplikasi desktop, apt…) dan file konverter dokumen dihosting dengan cara yang sama.',
  extensionHeading: 'Ekstensi browser dan alat AI di komputer Anda',
  extensionText:
    'Ekstensi browser GladOffice bersifat opsional. Ekstensi ini hanya berjalan di gladoffice.com, meminta dua izin (untuk berkomunikasi dengan program di komputer Anda dan menyimpan pengaturannya sendiri), tidak mengumpulkan apa pun, dan tidak mengirim apa pun ke internet. Ekstensi ini hanya meneruskan pesan antara halaman GladOffice dan alat baris perintah GladOffice di komputer Anda. Melalui alat baris perintah tersebut, alat AI yang Anda jalankan sendiri dapat membaca dan mengedit dokumen yang terbuka di halaman. Tidak ada koneksi yang dibuat sampai Anda mengizinkannya di halaman; halaman memberi tahu Anda saat alat terhubung, dan Anda dapat memutus koneksi kapan saja. Aplikasi desktop menerima koneksi yang sama, tetapi hanya dari komputer Anda sendiri. Apa yang diteruskan alat itu ke penyedia AI bergantung pada alat dan penyedia tersebut.',
  extensionSees:
    'Setelah Anda mengizinkan alat seperti itu, alat tersebut membaca tanpa bertanya lagi kepada Anda. Itu termasuk dua daftar. Tab yang terbuka di GladOffice: nama dan jenis masing-masing, apakah ada perubahan yang belum disimpan, format yang dapat dipakai untuk menyimpannya, dan apa yang sedang diputarnya. File terbaru: nama, jenis, ukuran, dan tanggal perubahan terakhir masing-masing, apakah Anda memberinya bintang, dan apakah sedang terbuka. Daftar tersebut tidak memuat apa pun dari isi file.',
  extensionOpenCheck:
    'Program di komputer Anda yang menyebut file dengan jalur lengkapnya dapat mengetahui, tanpa bertanya kepada Anda, apakah file itu sedang terbuka di GladOffice dan memiliki perubahan yang belum disimpan. Ini mencegahnya menimpa pekerjaan Anda.',
  extensionLimitedUse:
    'Penggunaan informasi oleh GladOffice Bridge mematuhi Kebijakan Data Pengguna Chrome Web Store, termasuk persyaratan Penggunaan Terbatas (Limited Use).',
  desktopHeading: 'Aplikasi desktop dan seluler, baris perintah',
  desktopText:
    'Aplikasi desktop dan seluler serta alat baris perintah tidak mengumpulkan data apa pun. AI di aplikasi bekerja seperti yang dijelaskan di atas, tetapi permintaan dikirim dari aplikasi, bukan dari browser. Jika Anda memilih untuk menyimpan kunci, kunci itu disimpan di penyimpanan aman sistem. Sekitar sekali sehari, aplikasi desktop memeriksa versi baru di GitHub, tempat rilisnya dipublikasikan. Aplikasi hanya mengirim nomor versinya, tanpa pengenal lain. Di Pembaruan & penyimpanan, Anda dapat memilih untuk diberi tahu terlebih dahulu atau menonaktifkan pemeriksaan. Alat baris perintah hanya mengunduh gambar yang alamatnya Anda berikan, serta templat, musik, gambar, dan file pengenalan teks dari situs kami sendiri saat suatu perintah memerlukannya; perintah verify-site miliknya juga membaca situs yang Anda sebutkan dan daftar rilis di GitHub. Perintah publish dan content miliknya terhubung ke Cloudflare atau GitHub dengan token akses Anda saat Anda menjalankannya, untuk memublikasikan situs web atau untuk membaca dan menyimpan artikelnya.',
  changesHeading: 'Perubahan',
  changesText: 'Saat halaman ini berubah, kami memperbarui tanggal di bagian akhirnya.',
  questionsHeading: 'Saran dan pertanyaan',
  questionsText:
    'Saran dan pertanyaan dapat disampaikan sebagai isu dan diskusi di GitHub ({github}) atau melalui email ke {email}.',
  updated: 'Terakhir diperbarui: {date}',
} satisfies SiteStrings
