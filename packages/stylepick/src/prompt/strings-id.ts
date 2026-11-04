// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Indonesian (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ID: Record<PageKind, string> = {
  deck: 'presentasi slide',
  poster: 'poster',
  site: 'situs web',
  doc: 'dokumen',
  social: 'unggahan media sosial',
  card: 'kartu',
}

const list = (xs: string[]) =>
  xs.length < 2
    ? (xs[0] ?? '')
    : `${xs.slice(0, -1).join(', ')}${xs.length > 2 ? ',' : ''} dan ${xs.at(-1)}`

export const PROMPT_ID: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Karakter visual',
  palette: 'Palet',
  type: 'Tipografi',
  detail: 'Garis, bentuk, dan gambar',
  composition: 'Komposisi',
  pictures: 'Gambar',
  avoid: 'Hindari',
  accentOnly: 'Sebagai sentuhan ringan',
  picture: {
    lead: 'Gaya {name}',
    palette: 'Palet',
    roles: {
      ground: 'latar',
      text: 'goresan di latar depan',
      primary: 'warna utama',
      accent: 'aksen',
      accent2: 'sentuhan warna paling kecil',
    },
    aspect: 'Rasio aspek: 3:2 (ubah sesuai kebutuhan)',
    avoid: 'Hindari',
    exclusions: {
      text: 'teks atau huruf',
      logos: 'logo',
      watermarks: 'tanda air',
      brands: 'merek nyata',
      people: 'orang nyata',
    },
  },
  forKind: (name, kind) => `Buat templat ${KIND_ID[kind]} dengan gaya ${name}.`,
  forUser: (name) => `Buat desain dengan gaya ${name}.`,
  forAi: (name) => `Gaya: ${name}. Buat desain dengan gaya ini.`,
  reference:
    'Gunakan ini sebagai acuan, bukan aturan kaku: pertahankan jiwa gayanya dan sesuaikan detailnya dengan konten.',
  roles: {
    ground: 'latar halaman',
    surface: 'panel dan kartu',
    text: 'teks',
    muted: 'teks sekunder',
    primary: 'warna utama: judul, bentuk penting, tombol',
    accent: 'warna kedua, pada area yang lebih kecil',
    accent2: 'warna ketiga, untuk sentuhan paling kecil',
    line: 'garis pemisah dan garis tepi',
  },
  lightSet: 'Halaman terang',
  darkSet: 'Halaman gelap',
  voiceLabel: 'Nada bahasa',
  cjk: 'Untuk teks bahasa Mandarin, Jepang, dan Korea',
  heading: 'Judul',
  body: 'Teks isi',
  accentFace: 'Kutipan dan penekanan',
  lines: 'Garis',
  shapes: 'Bentuk dan bingkai gambar',
  photos: 'Pengolahan foto',
  icons: 'Ikon',
  density: 'Kepadatan',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'garis ganda',
          thickThin: 'garis tebal lalu tipis',
          thinThick: 'garis tipis lalu tebal',
          tri: 'garis rangkap tiga',
        }[l.compound],
      l.dash &&
        {
          dashed: 'putus-putus',
          dotted: 'titik-titik',
          'dash-dot': 'setrip dan titik berselang-seling',
        }[l.dash],
      `garis pemisah setebal ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'gambar dipotong mengikuti bentuk ini'
        : s.corners === 0
          ? 'sudut siku-siku'
          : `sudut membulat dengan radius ${Math.round(s.corners * 100)} % dari sisi pendek`,
      s.shadow && 'bayangan lembut',
      s.glow && 'pendar',
      s.outlined && 'kartu dengan garis tepi',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Tata letak untuk digunakan bergantian:',
  plan: {
    deck: (l) =>
      `Rencanakan slide: sampul memakai tata letak ${l[0]}, pembuka bagian memakai ${l[1] ?? l[0]}, dan slide isi bergantian memakai ${list(l)}. Jangan gunakan tata letak yang sama pada dua slide berturut-turut; beri setiap slide satu pusat perhatian yang jelas.`,
    poster: (l) =>
      `Pilih satu tata letak, ${l[0]}${l[1] ? ` atau ${l[1]}` : ''}, dan terapkan dengan konsisten: satu elemen dominan, semua elemen lain jauh lebih kecil.`,
    site: (l) =>
      `Bagian pembuka utama memakai tata letak ${l[0]}; bagian-bagian di bawahnya bergantian memakai ${list(l.slice(1).length ? l.slice(1) : l)} di atas satu kisi yang konsisten.`,
    doc: (l) =>
      `Sampul memakai tata letak ${l[0]}; halaman dalam memakai ${l[1] ?? l[0]}, dengan ${l[2] ?? l[0]} untuk halaman yang menonjolkan bahasan khusus.`,
    social: (l) =>
      `Satu tata letak per unggahan, ${l[0]}; dalam satu seri, gunakan ${list(l)} secara bergantian.`,
    card: (l) =>
      `Sisi depan memakai tata letak ${l[0]}; sisi belakang lebih tenang, memakai ${l[1] ?? l[0]}.`,
  },
  examples: {
    title: 'Contoh untuk dipelajari',
    intro:
      'Jika dapat membuka tautan web, pelajari contoh-contoh ini terlebih dahulu: semuanya menunjukkan penerapan gaya ini. Ikuti karakter visualnya (warna, tipografi, garis, tekstur, komposisi); jangan pernah menyalin konten, kata-kata, atau gambarnya. Jika tidak memiliki akses web, lewati bagian ini.',
    page: 'Halaman web aktif dengan gaya ini',
    picture: 'Gambar dengan gaya ini',
    preview: 'Desain dengan gaya ini',
    colon: ': ',
  },
  fonts: {
    title: 'Font',
    roles: {
      heading: 'Judul',
      body: 'Teks isi',
      accent: 'Kutipan dan penekanan',
      'zh-heading': 'Judul bahasa Mandarin',
      'zh-body': 'Teks isi bahasa Mandarin',
      'ja-heading': 'Judul bahasa Jepang',
      'ja-body': 'Teks isi bahasa Jepang',
      'ko-heading': 'Judul bahasa Korea',
      'ko-body': 'Teks isi bahasa Korea',
    },
    gladoffice:
      'Muat setiap font dari situs font GladOffice: masukkan barisnya ke <head> halaman, lalu atur font-family-nya dalam CSS.',
    google:
      'Muat font dari Google Fonts: masukkan baris ini ke <head> halaman, lalu atur font-family setiap font dalam CSS.',
    googleMissing:
      'Font berikut tidak tersedia di Google Fonts, jadi muat dari situs font GladOffice, masing-masing dengan baris tersendiri di <head>:',
    download: 'Sajikan berkas font bersama halaman. Untuk setiap font di bawah ini:',
    steps: [
      '1. Unduh semua arsip zip font tersebut dan ekstrak semuanya ke folder khusus font itu di samping berkas halaman; simpan berkas lisensinya di sana (setiap zip memuat berkas lisensi yang sama).',
      '2. Masukkan baris-barisnya ke <head> halaman.',
      '3. Atur font-family-nya dalam CSS.',
    ],
    zip: 'Arsip zip',
    folder: 'Folder',
    fallback:
      'Jika font gagal dimuat, gunakan keluarga font generik yang paling mendekati (serif, sans-serif, monospace, atau cursive, sesuai kebutuhan), jangan pernah memakai font lain yang disebut dengan nama tertentu.',
    colon: ': ',
  },
  forUserKind: (name, kind) => `Rancang ${KIND_ID[kind]} dengan gaya ${name}.`,
  guide: {
    process: 'Cara kerja',
    processLines: [
      '1. Sebelum menyusun tata letak, catat apa yang dibuat, siapa yang memakainya dan di mana, apa yang harus mereka pahami dalam tiga detik, serta satu ciri khas gaya ini yang akan mereka ingat.',
      '2. Bayangkan versi yang akan dibuat siapa saja, lalu buat versi yang berbeda: biarkan gaya ini membentuk komposisi, bukan sekadar mengganti warna tata letak siap pakai.',
      '3. Gunakan konten nyata dan spesifik (nama, tempat, tanggal, harga). Jangan gunakan lorem ipsum atau nama perusahaan dan orang rekaan; jangan mengarang testimoni, penghargaan, atau statistik. Hilangkan fakta yang tidak diberikan alih-alih mengarangnya; jangan sisakan bagian kosong atau catatan “akan dikonfirmasi”.',
      '4. Tinjau sekali sebelum menjawab. Saat desain diburamkan, apakah elemen utama masih terbaca lebih dahulu? Apakah desain ini bisa dipakai untuk topik lain tanpa perubahan? Apakah setiap elemen punya fungsi? Apakah karakter gayanya melemah? Perbaiki semuanya dalam satu kali peninjauan, lalu berhenti.',
    ],
    craft: 'Kaidah desain',
    craftLines: [
      '- Tipografi: hanya gunakan font di atas; ukuran tiap tingkat setidaknya 1.3 kali tingkat berikutnya; judul utama paling banyak tiga baris; tinggi baris teks isi 1.4 hingga 1.6 (1.6 hingga 1.8 untuk bahasa Mandarin, Jepang, dan Korea), 45 hingga 75 karakter per baris; penekanan melalui ketebalan atau ukuran, jangan hanya mengganti warna satu kata.',
      '- Ruang: satu skala (4, 8, 16, 24, 32, 48, 64, 96 px); rapat di dalam kelompok, lapang di antaranya, lebih luas di atas judul daripada di bawahnya; beberapa garis perataan bersama.',
      '- Warna: ikuti peran palet di atas. Kontras teks isi setidaknya 4.5:1 terhadap apa yang benar-benar ada di belakangnya, teks besar 3:1; teks di atas gambar hanya pada area yang tenang atau di atas lapisan semitransparan penambah kontras.',
      '- Teks: singkat dan konkret, judul utama yang hanya cocok untuk topik ini, tombol yang menyebutkan tindakannya. Tanpa kata-kata kosong (tingkatkan, tanpa hambatan, bebaskan potensi, generasi terbaru), tanpa slogan “Bukan X. Y.”.',
      '- Gambar: gunakan medium yang sesuai dengan gaya ini dan satu bahasa visual; jumlah sedikit, ukuran besar, masing-masing punya fungsi; objek tunggal dipisahkan dari latarnya; jangan potong bagian penting. Tanpa teks, logo, merek nyata, atau orang nyata, dan jangan merakit gambar dari bentuk-bentuk dasar. Jika tidak dapat membuat gambar, tulis instruksi untuk setiap gambar mengikuti pola di atas dan sediakan bingkai berlabel.',
      '- Hilangkan ciri-ciri desain AI yang lazim kecuali gaya ini memang membutuhkannya: label huruf kapital di atas setiap judul, “01 —” atau “02 / 06” sebagai hiasan, deretan “A · B · C”, panah yang ditempelkan pada tombol, tiga kartu berikon yang identik dalam satu baris, kartu di dalam kartu, gradasi ungu ke biru, pendar, ikon emoji.',
      '- Variasi: ubah komposisi antarhalaman dan antarbagian, jangan ulangi tata letak dua kali berturut-turut; jangan otomatis memakai bagian pembuka yang terpusat, kisi kartu, atau pembagian dua sama besar.',
      '- Jika dapat melampirkan gambar, tambahkan dua atau tiga contoh gambar gaya ini sebagai acuan medium, warna, dan tekstur, bukan sebagai acuan subjeknya.',
    ],
    kind: {
      site: {
        title: 'Untuk situs web',
        lines: [
          '- Halaman responsif yang berfungsi dalam HTML dan CSS: dari lebar 320 px hingga layar besar tanpa gulir menyamping, satu kolom pada ponsel; teks isi 16 hingga 18 px, tidak ada yang di bawah 14 px; judul bagian setidaknya 32 px pada layar desktop.',
          '- Layar pertama menjelaskan apa yang ditawarkan dan menyediakan satu tindakan utama. Jangan otomatis mengikuti urutan bagian pembuka, tiga fitur, testimoni, ajakan bertindak: setiap bagian harus memiliki komposisi dan alasan keberadaannya sendiri.',
          '- Apa pun yang mengarah ke suatu alamat harus berupa tautan <a href>, meskipun tampil seperti tombol; tautan ke situs lain dibuka di tab baru (rel="noopener noreferrer"). Setiap tautan dan tombol memiliki tampilan yang jelas saat disorot kursor dan saat mendapat fokus, tanpa bergeser atau menyembunyikan teks, kursor berbentuk tangan, serta area sasaran 44 px.',
          '- Jika ada palet terang dan gelap, ikuti prefers-color-scheme dan periksa kontras pada keduanya.',
          '- Gerak: singkat (150 hingga 500 ms, transform dan opacity), animasi masuk hanya sekali, tidak ada gerakan tanpa henti; patuhi prefers-reduced-motion; konten terlihat tanpa JavaScript.',
          '- Garis pemisah, titik, blok, dan bingkai dibuat dengan CSS, bukan SVG atau gambar; ikon dari satu set dengan satu ketebalan garis; HTML semantik, teks alternatif, label di atas kolom isian.',
          '- Periksa pada lebar 320, 390, 768, dan 1280 px.',
        ],
      },
      deck: {
        title: 'Untuk presentasi slide',
        lines: [
          '- Slide berasio 16:9 (1920 × 1080). Buat kerangka terlebih dahulu: peran, judul, inti pesan dalam satu kalimat, dan visual utama setiap slide. Satu gagasan per slide.',
          '- Judul menyatakan inti pesan (“Pemesanan naik 28 % sejak Mei”, bukan “Pemesanan”), dalam satu atau dua baris.',
          '- Pada lebar 1920 px: judul 56 hingga 96 px, teks isi setidaknya 28 px, tidak ada yang di bawah 20 px, paling banyak sekitar 40 kata per slide. Pecah slide yang terlalu padat alih-alih mengecilkan teksnya.',
          '- Satu kisi dan sistem margin pada semua slide; judul dan elemen berulang tetap di tempat yang sama.',
          '- Setidaknya empat kelompok tata letak dalam delapan slide, jangan gunakan tata letak yang sama dua kali berturut-turut, beri slide yang tenang setelah slide yang padat.',
          '- Tiga angka atau lebih disajikan sebagai grafik dengan label langsung pada data dan nilai utama ditonjolkan; langkah-langkah menjadi diagram alur; satu angka besar dapat mengisi satu slide penuh.',
          '- Setiap slide memiliki catatan pembicara: dua hingga empat kalimat tentang apa yang harus disampaikan.',
          '- Akhiri dengan penutup yang konkret: tindakan, kontak, atau tanggal.',
        ],
      },
      poster: {
        title: 'Untuk poster atau selebaran',
        lines: [
          '- Hasilkan bidang desain berukuran tetap (misalnya A3 tegak atau 1080 × 1350 px), bukan halaman yang digulir.',
          '- Satu elemen dominan, gambar atau judul utama, dan tiga tingkat yang jelas: judul utama, fakta penting, teks kecil. Desain terbaca dalam setengah detik pada lebar 300 px dan dari jarak beberapa meter.',
          '- Judul utama terdiri dari beberapa kata; kelompokkan tanggal, tempat, dan cara berpartisipasi di titik akhir alur pandangan.',
          '- Utamakan gagasan visual, bukan hiasan: gambar dan kata-kata membentuk satu komposisi.',
          '- Semua elemen penting berjarak setidaknya 5 % dari tepi; untuk cetak tambahkan area lebih potong 3 mm dan gunakan teks kecil berukuran setidaknya 8 pt.',
          '- Jangan letakkan teks pada bagian gambar yang ramai; kontras harus tetap jelas saat dicetak dan dilihat di bawah cahaya siang.',
        ],
      },
      social: {
        title: 'Untuk unggahan media sosial',
        lines: [
          '- Gunakan ukuran platform: 1080 × 1080, 1080 × 1350, atau 1080 × 1920 untuk cerita (jangan letakkan teks penting pada 220 px teratas dan 300 px terbawah).',
          '- Unggahan menghentikan guliran dalam setengah detik: satu subjek, satu pesan, judul utama tiga hingga delapan kata berukuran setidaknya 80 px, tidak ada yang di bawah 24 px.',
          '- Karusel dibuka dengan pemikat perhatian, menyajikan satu gagasan per slide, dan diakhiri dengan langkah berikutnya; satu sistem visual, komposisi berbeda pada setiap slide.',
          '- Kontras tinggi dan sedikit kata; tanpa teks kecil, maupun tautan atau kode QR yang tidak bisa digunakan saat melihat linimasa.',
        ],
      },
      doc: {
        title: 'Untuk dokumen',
        lines: [
          '- Halaman A4 atau Letter dengan margin 18 hingga 25 mm; teks isi 10 hingga 12 pt dengan tinggi baris sekitar 1.45, 60 hingga 75 karakter per baris; tingkat judul dibedakan dengan jelas sehingga bisa membentuk daftar isi.',
          '- Gaya paling menonjol pada sampul, judul, garis pemisah, dan aksen; halaman isi tetap tenang dan mudah dibaca, serta tetap tercetak baik dalam skala abu-abu.',
          '- Awali dengan pengantar singkat yang menyatakan inti pesan; tampilkan satu kutipan atau angka penting dalam ukuran besar sebagai pusat perhatian halaman.',
          '- Tabel memiliki baris judul, angka beserta satuannya ditata sejajar, tanpa garis vertikal; ilustrasi diberi keterangan.',
          '- Judul tetap bersama teksnya, jangan sisakan satu baris sendirian di bagian atas atau bawah halaman; sertakan nomor halaman dan kepala halaman berulang.',
          '- Dalam HTML, tambahkan CSS cetak (ukuran dan margin @page).',
        ],
      },
      card: {
        title: 'Untuk kartu',
        lines: [
          '- Format kecil berukuran tetap (undangan 5 × 7 in, kartu ucapan, kartu nama 85 × 55 mm), sisi depan dan, jika diperlukan, sisi belakang yang lebih tenang.',
          '- Satu pesan utama; informasi pokok (nama, tanggal, waktu, tempat, cara membalas) dikelompokkan dan mudah dibaca, tidak ada yang di bawah 7 pt pada kartu nama atau 9 pt pada kartu lainnya.',
          '- Satu gambar atau ornamen khas gaya ini; komposisi terpusat cocok untuk undangan dan kartu ucapan.',
          '- Jauhkan teks 4 mm dari garis potong ke arah dalam dan tambahkan area lebih potong 3 mm untuk cetak.',
        ],
      },
    },
  },
  subject:
    'Tulis setiap instruksi gambar mengikuti templat ini dengan mengganti `{subject}` menjadi satu kalimat sederhana yang menyebutkan semua elemen yang harus muncul, misalnya: “Subjek: alam benda di atas meja: teko keramik bulat, dua cangkir kecil, dan buku tertutup.” Tanpa teks, logo, atau wajah dalam gambar.',
}
