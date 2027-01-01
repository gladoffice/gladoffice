// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Indonesian (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_ID: Record<PageKind, string> = {
  deck: 'presentasi',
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
  designmd: {
    title: '{name} — sistem desain',
    intro:
      'Ini adalah sistem desain proyek ini. Setiap layar, halaman, dan dokumen di dalamnya mengikuti berkas ini: gunakan hanya token dan aturan ini, dan jangan pernah membuat warna, font, ukuran, atau efek baru.',
    colours: 'Token warna',
    lightScheme: 'Tema terang',
    darkScheme: 'Tema gelap',
    oneScheme: 'Gaya ini hanya punya satu tema: pertahankan warna ini juga di mode gelap.',
    tokens: {
      bg: 'latar halaman',
      surface: 'panel, kartu, dan kolom isian',
      text: 'teks isi dan judul',
      'text-muted': 'teks sekunder',
      primary: 'warna utama: tombol utama, bentuk penting, tautan jika kontrasnya memadai',
      secondary: 'warna kedua, pada area yang lebih kecil',
      accent: 'warna ketiga, untuk sentuhan paling kecil',
      border: 'garis pemisah dan garis tepi',
      'on-primary': 'teks dan ikon di atas warna utama',
    },
    css: 'Selalu gunakan sebagai properti kustom CSS, jangan pernah sebagai nilai mentah di dalam komponen:',
    pass: 'Pasangan teks yang lolos AA (4.5:1); gunakan teks hanya dalam pasangan ini:',
    pair: '{fg} di atas {bg}: {ratio}:1',
    typography: 'Tipografi',
    families: 'Gunakan keluarga font ini untuk semua teks:',
    scale: 'Skala tipe: rasio {ratio} pada teks isi 16 px. Gunakan hanya ukuran ini:',
    scaleHead: '| Tingkat | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Judul 1',
      h2: 'Judul 2',
      h3: 'Judul 3',
      h4: 'Judul 4',
      body: 'Teks isi',
      small: 'Kecil',
      caption: 'Keterangan',
    },
    weights: 'Ketebalan: judul {heading}, teks isi {body}, penekanan {bold}.',
    accentWeight: 'Kutipan dan penekanan: ketebalan {accent}.',
    leading:
      'Tinggi baris: judul {heading}, teks isi {body}, teks isi bahasa Mandarin, Jepang, dan Korea {cjk}.',
    space: 'Ruang, bentuk, dan kedalaman',
    spacing:
      'Skala spasi; langkah dasarnya {base} px. Setiap margin, jarak, dan padding adalah salah satu langkah ini:',
    corners: 'Sudut: kecil {sm}, sedang {md}, besar {lg}, bulat penuh {full}.',
    pillCorners:
      'Tombol, kolom isian, dan chip dibuat bulat penuh; kartu dan dialog memakai sudut besar.',
    border: 'Garis tepi: {border}.',
    noBorder: 'Garis tepi: tidak ada; pisahkan area dengan warna permukaan dan ruang kosong.',
    shadows: 'Bayangan: {one} untuk bagian yang terangkat, {two} untuk dialog dan menu.',
    noShadow: 'Bayangan: tidak ada; kedalaman hanya berasal dari warna dan garis tepi.',
    rules: 'Garis pemisah: {name} ({detail}).',
    surface: 'Permukaan: isian rata.',
    glass:
      'Permukaan: panel tembus pandang di atas latar yang diburamkan (`backdrop-filter: blur(16px)`), dengan garis tepi sebagai sorotan.',
    texture: 'Tekstur: {texture}, hanya di atas latar halaman, jangan pernah di bawah teks kecil.',
    components: 'Komponen',
    componentsIntro:
      'Bangun setiap kontrol dari token di atas. Setiap kontrol memiliki status berikut:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Aktif (ditekan): {active}.',
      focus: 'Focus-visible: {focus}; jangan pernah dihapus.',
      disabled: 'Nonaktif: {disabled}; tanpa hover.',
      selected: 'Terpilih: {selected}.',
    },
    parts: {
      primary: 'Tombol utama',
      secondary: 'Tombol sekunder',
      ghost: 'Tombol ghost',
      input: 'Kolom isian dan pilihan',
      card: 'Kartu',
      nav: 'Bilah navigasi',
      chip: 'Tag dan chip',
      link: 'Tautan',
      table: 'Tabel',
      dialog: 'Dialog',
      icons: 'Ikon',
    },
    layout: 'Tata letak dan responsif',
    patterns: 'Gunakan pola halaman ini, dan variasikan dari halaman ke halaman:',
    grid: 'Grid: 12 kolom dengan jarak antarkolom {gutter} px; konten selebar maksimal {max} px, di tengah.',
    breakpoints: 'Breakpoint:',
    steps: {
      small:
        'Di bawah 640 px: satu kolom; setiap judul turun satu tingkat; margin samping {margin} px.',
      medium: '640 sampai 1023 px: hingga 6 kolom; navigasi diciutkan menjadi tombol menu.',
      large: '1024 sampai 1279 px: 12 kolom dan bilah navigasi penuh.',
      wide: '1280 px ke atas: konten tetap {max} px; hanya ruang di sekitarnya yang bertambah.',
    },
    pictures: 'Gambar',
    photos: 'Pengolahan foto: {photos}.',
    frames: 'Bingkai: {name} ({detail}).',
    pattern:
      'Instruksi gambar untuk model gambar; ganti {subject} dengan apa yang ditampilkan gambar:',
    materials: 'Materi lain',
    slides:
      'Slide: 1920 × 1080 px; judul {title} px (Judul 1 × 2); teks isi minimal 24 px; satu gagasan per slide; variasikan pola halaman di atas.',
    documents:
      'Dokumen: teks isi {body} pt; judul {h4}, {h3}, {h2}, dan {h1} pt; warna dan keluarga font yang sama.',
    posters:
      'Poster: tentukan dulu ukuran display ({display} px pada lebar 1080 px); semua yang lain jelas lebih kecil.',
    never: 'Jangan pernah',
    tokensOnly:
      'Jangan pernah memakai warna, font, ukuran, sudut, atau bayangan yang bukan salah satu token di atas.',
    failing: 'Jangan pernah menaruh teks {fg} di atas {bg}: {ratio}:1 tidak lolos AA.',
  },
  forUserKind: (name, kind) => `Rancang ${KIND_ID[kind]} dengan gaya ${name}.`,
  subject:
    'Tulis setiap instruksi gambar mengikuti templat ini dengan mengganti `{subject}` menjadi satu kalimat sederhana yang menyebutkan semua elemen yang harus muncul, misalnya: “Subjek: alam benda di atas meja: teko keramik bulat, dua cangkir kecil, dan buku tertutup.” Tanpa teks, logo, atau wajah dalam gambar.',
  video: {
    intro: 'Buat video dengan gaya {name}.',
    motion: 'Gerakan',
    rules: 'Video',
    personalities: {
      calm: 'Tenang: tidak tergesa-gesa dan lembut; tidak ada yang memantul. Kurva gerak: ease-out.',
      smooth:
        'Mulus: elemen meluncur sekitar 12 px ke posisinya dan berhenti tanpa melampaui titik akhir. Kurva gerak: cubic-bezier(0.22, 1, 0.36, 1), ease-out yang kuat.',
      spring:
        'Elastis: elemen membesar dari 96 % dengan sedikit melampaui ukuran akhir, lalu menetap. Kurva gerak: pegas.',
      'stop-motion':
        'Stop motion: setiap gerakan dalam 4 langkah yang terlihat, seolah dibuat frame demi frame; setiap elemen mendarat dengan kemiringan acak hingga 1°.',
      showcase:
        'Sorotan: satu gerakan khas membawa seluruh energi; semua yang lain tetap tenang. Kurva gerak: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Judul dan angka',
      text: 'Teks dan tombol',
      picture: 'Gambar',
      other: 'Ikon, bagan, dan bentuk',
    },
    entrance: '{part} masuk: {effect}, {ms} ms ({frames} frame)',
    stagger:
      'Jeda antarelemen {ms} ms ({frames} frame), menyebar ke luar dari hal yang memicu gerakan; setiap elemen mulai saat elemen sebelumnya selesai sepertiga.',
    exit: 'Keluar {min}–{max} ms, 40–50 % lebih singkat daripada saat masuk dan makin cepat, atau pergi bersama kamera; jangan pernah memudar setelah diam.',
    emphasis: 'Penekanan: {effect}, satu kali, pada angka kunci atau ajakan bertindak.',
    noEmphasis: 'Penekanan lewat ukuran dan warna, bukan lewat gerakan.',
    transition:
      'Transisi khas dari medium gaya itu sendiri (kertas yang terlipat atau sobek, tinta yang meresap, foto yang terbuka melalui sebuah objek di dalamnya): {effect}, {ms} ms ({frames} frame), pada potongan yang paling menentukan.',
    effects: {
      fade: 'muncul perlahan',
      'fly-up': 'naik ke posisinya dari bawah',
      'fly-left': 'meluncur masuk dari kiri',
      zoom: 'membesar dari ukuran sedikit lebih kecil',
      wipe: 'tersapu masuk',
      typewriter: 'diketik huruf demi huruf',
      pulse: 'satu denyutan',
      grow: 'membesar sedikit lalu menetap',
      teeter: 'goyangan kecil dari sisi ke sisi',
      spin: 'satu putaran penuh',
    },
    transitions: {
      fade: 'warna latar meluap dari sebuah objek di layar lalu surut ke shot berikutnya',
      dissolve: 'match cut pada bentuk atau warna yang sama-sama dimiliki kedua shot',
      push: 'shot berikutnya mendorong shot lama keluar ke arah yang sudah dituju benda-benda',
      wipe: 'sapuan dengan bentuk dari dunia dalam gambar (tepi halaman, goresan, objek yang melintasi bingkai)',
      zoom: 'kamera menembus sebuah objek (jendela, huruf, titik) masuk ke shot berikutnya',
      cover: 'shot berikutnya meluncur menutupi shot lama, mengikuti objek yang melintasi bingkai',
      uncover:
        'shot lama meluncur pergi seperti halaman atau kartu sehingga shot berikutnya terlihat',
      split: 'bingkai terbelah membuka sepanjang sebuah garis dalam gambar',
      morph: 'elemen bersama berpindah ke tempat barunya',
      circle: 'iris yang membuka dari sebuah objek di layar (matahari, titik, lensa)',
    },
    frame:
      'Ukuran video: 16:9 (1920 × 1080) atau 9:16 (1080 × 1920), 30 fps. Letakkan teks dan wajah di area aman, 5 % ke dalam dari setiap tepi; pada 9:16, kosongkan juga 15 % bagian atas dan 20 % bagian bawah, tempat aplikasi menaruh tombolnya.',
    shots:
      'Shot sepanjang {min}–{max} s; setiap shot menyebutkan apa yang dilakukan subjek (dengan kata kerja aksi: "muncul" bukan salah satunya). Variasikan tata letak di atas dari shot ke shot.',
    subject:
      'Rekam sebuah subjek, bukan halaman: {subject}. Subjek itu beraksi di setiap shot (berpindah, berputar, miring, mendarat) dan memandu mata melintasi potongan; di sedikitnya separuh shot ada sesuatu yang berputar.',
    subjects: {
      photo: 'potongan satu benda nyata dari foto (perahu, cangkir, sepeda)',
      painting: 'satu objek yang dilukis (perahu, buah, burung)',
      drawing: 'satu objek gambar garis yang menggambar dirinya sendiri',
      print:
        'satu motif cetak, dipahat seperti cetakan blok atau stempel (burung, kunci, matahari)',
      craft:
        'satu objek dari kertas atau kerajinan (burung dari kertas gunting, perahu lipat, hati yang dijahit)',
      digital: 'satu objek vektor datar atau piktogram',
      'art-movement': 'satu objek yang digambar dengan bentuk khas alirannya',
      'east-asian': 'satu objek yang dilukis dengan kuas (ikan, ranting, bulan)',
      'world-folk': 'satu motif rakyat (burung, bunga, sosok)',
      design:
        'satu objek geometris yang berperilaku seperti benda nyata (cakram dan gagang: wajan yang diangkat, dimiringkan, lalu diletakkan)',
      animation: 'satu karakter atau properti yang digambar dalam gaya itu',
      genre: 'satu objek lambang genre itu',
      literature: 'satu objek dari dunia ceritanya (buku, lampu, surat)',
      profession: 'satu alat atau produk profesi itu',
      'world-contemporary': 'satu objek dari jalanan dan layar budaya itu',
    },
    craft: {
      photo:
        'Biarkan lensa yang bergerak: dorong masuk pelan, geser melewati benda dekat yang di luar fokus, pindahkan fokus dari dekat ke jauh. Foto yang hanya membesar tampak seperti salindia: pisahkan subjek dari latar dan gerakkan keduanya dengan kecepatan berbeda. Suara: tempat itu sendiri (angin, jalan, ruangan), tangan pada benda, paling banyak satu klik rana.',
      print:
        'Bangun gambar seperti mesin cetak: satu tinta rata setiap kali, sedikit meleset dari register, lalu ditekan; lembaran terangkat, berbalik, dan menumpuk di bawah kamera yang tegak lurus ke kertas. Bayangan lembut dan pendar mengubah tinta jadi cahaya: tinggalkan, biarkan warna muncul utuh. Suara: rol, dentum mesin press, kertas bergeser dan robek.',
      'east-asian':
        'Biarkan bagian kosong gambar berperan: kamera menyusurinya seperti tangan membuka gulungan lukisan, dan kabut, air, atau bidang polos menyambung dua tempat. Ornamen dari tepi ke tepi tak memberi mata arah: gerakkan satu benda saja di bagian terbuka dan biarkan tenang sebelum potongan. Suara: satu petikan dawai atau ketukan kayu diliputi hening, air, kertas.',
      painting:
        'Biarkan cat yang membuat perubahan: sapuan meletakkan bentuk, lapisan cair menyebar, satu warna merayap ke bawah tetangganya; kamera mendekati permukaan, entah anyaman, gurat, atau kilap. Tekstur yang merayap di atas bentuk bergerak tampak seperti filter: tetapkan butiran pada bidang dan sapuan pada objeknya. Suara: bulu kuas, air, kain pada permukaan.',
      drawing:
        'Biarkan goresan muncul seperti tangan membuatnya (garis, titik, gosokan, bercak), bentuk utama sebelum detail, kamera dekat tempat goresan jatuh. Gambar yang tergurat di mana-mana sekaligus tampak buatan mesin: biarkan satu tempat memimpin. Garis makhluk hidup boleh bergetar dari gambar ke gambar; kertasnya diam. Suara: alat pada bidangnya.',
      craft:
        'Gerakkan potongan seperti jari: geser, lipat, putar pada engsel, letakkan, dengan jeda singkat saat tangan melepas; kamera rendah dan dekat. Potongan yang meluncur tanpa bobot tampak tempelan: pasang satu lampu tetap, di depan atau belakang, yang menanggapi tiap gerak, dan biarkan kertas kusut, benang menegang, tanah liat penyok. Suara: bahan disentuh, dilipat, diketuk.',
      digital:
        'Bergeraklah menurut aturan pembangun gambar: piksel melompat satu sel penuh, karakter berganti di tempat, garis luar melengkung lewat titiknya, benda padat berputar di bawah satu cahaya tetap. Piksel atau karakter yang berputar atau berskala mulus merusak grid: gambar ulang di tiap langkah dan geser per sel penuh; di tempat lain kamera boleh meluncur. Suara: nada pendek bersih, klik tombol, dengung rendah.',
      'art-movement':
        'Gerakkan gagasan aliran itu sendiri: bidang saling bergeser, titik berkumpul menjadi bentuk, sosok bervolume berputar dalam satu cahaya miring. Lukisan terkenal dengan zoom lambat adalah salindia museum: bangun adegan baru dari jenis bentuknya dan biarkan beraksi satu per satu. Suara: alat pada bidangnya, serta satu instrumen atau bunyi zaman itu.',
      'world-folk':
        'Biarkan pola dibuat di depan mata: tumbuh menurut urutan ditenun, disulam, diukir, atau dilukis, kamera menyusuri bingkai lalu mundur melihat keseluruhan. Motif yang dibengkokkan atau dicampur dengan daerah lain kehilangan makna: gerakkan utuh dan jaga simetrinya. Suara: alat tenun, jarum, pahat, atau kuas bekerja, halaman rumah di belakang.',
      design:
        'Bergeraklah lewat konstruksi: bagian meluncur di sumbu tata letak, mengunci, membelah, berputar pada poros nyata; kamera melaju lurus di sepanjang tepi atau naik dinding. Bila semua bergerak, keteraturan hilang: gerakkan satu, biarkan yang lain menjawab, dan akhiri shot pada bingkai yang layak jadi poster. Suara: klik kering, grendel, kayu, kaca, atau baja.',
      animation:
        'Bergerak dari pose ke pose: ancang-ancang kecil, perubahan cepat, lalu jeda saat hanya mata, rambut, atau kain yang bergerak, sementara latar bergeser dengan lajunya sendiri. Sosok yang dihaluskan merata tampak melayang: biarkan bobot memimpin dan bagian longgar menyusul. Tanpa sosok, tanda melompat dan berubah dari frame ke frame. Suara: langkah, kain, satu pukulan tepat tiap sentuhan.',
      genre:
        'Biarkan cahaya membangun suasana sebelum benda apa pun: menyapu, berkilat, berkedip, atau padam, dan subjek menanggapinya; kamera menemukan benda dari balik tepi atau mengikuti jejak. Semua properti genre sekaligus adalah toko kostum: beri tiap shot satu petunjuk, sisanya di luar bingkai. Suara: ruangan atau cuaca, lalu satu bunyi yang belum terjelaskan.',
      literature:
        'Ceritakan lewat yang ditinggalkan orang: pintu sedikit terbuka, uap di atas cangkir, lampu yang meredup; kamera beranjak dari detail kecil ke maknanya, dan potongan menjawab pertanyaan atau menundanya. Gambar yang mengulang kata di sebelahnya tak menambah apa pun: tunjukkan saat sebelum atau sesudahnya. Suara: halaman, pena, langkah di kamar sebelah, lalu hening.',
      profession:
        'Tunjukkan pekerjaan dalam urutan sebenarnya: alat mencengkeram, melakukan satu hal tepat, dan hasilnya tetap terlihat; kamera dari meja kerja ke titik sentuh lalu kembali. Jabat tangan dan ikon melayang cocok untuk usaha apa pun: rekam satu gerak khas yang hanya dilakukan profesi ini, dalam cahaya tempat kerjanya. Suara: alat itu pada bahannya, ruangan yang bekerja.',
      'world-contemporary':
        'Bergeraklah seperti tempat itu: papan nama menyala bagian demi bagian, panel berlukis menggelinding lewat, pintu gulung terangkat, label ditempel keras; kamera berjalan setinggi mata dan berhenti pada satu hal. Tumpukan lambang negara adalah lapak suvenir: pilih satu benda sehari-hari, biarkan warna dan ausnya menceritakan tempat. Suara: lalu lintas, suara orang, radio di dalam rumah.',
    },
  },
  check: {
    strongest:
      'Terapkan ciri gaya yang paling kuat pada satu hal yang perlu dilihat pertama; jaga agar teks isi dan detail kecil tetap sederhana dan mudah dibaca.',
    share: 'sekitar {pct} %',
    ratio: 'Skala tipografi: setiap ukuran {ratio} kali ukuran di bawahnya.',
    tiers: {
      display: 'Teks pajangan',
      heading: 'Judul',
      label: 'Label',
      body: 'Teks isi',
    },
    cases: {
      upper: 'huruf kapital',
      lower: 'huruf kecil',
      title: 'kapital pada kata utama',
      sentence: 'kapital di awal kalimat',
      'small-caps': 'kapital kecil',
    },
    tier: '{tier}: {case}, spasi huruf {tracking} em, tinggi baris {leading}',
    title: 'Sebelum selesai, periksa hal berikut:',
    colours: 'Hanya warna ini:',
    shares: 'Hanya warna dan proporsi ini:',
    fonts: 'Gunakan hanya fon dan ketebalan ini: {fonts}.',
    pairs: 'Teks isi hanya memakai pasangan warna ini (4.5:1):',
    large: 'Judul dan teks besar juga boleh memakai pasangan berikut dengan rasio minimal 3:1:',
    pair: '{fg} pada {bg} ({ratio}:1)',
    buttons:
      'Label tombol pada {bg}: tidak ada warna yang mencapai 4.5:1; hasil terbaik {fg} dengan {ratio}:1, jadi buat label besar dan tebal.',
    avoid: 'Jangan gunakan yang berikut',
    preview:
      'Jika hasilnya dapat dipratinjau atau dirender, lihat dan perbaiki apa pun yang melanggar daftar ini.',
  },
  never: {
    items: {
      colour: 'Kumpulan warna',
      fonts: 'Pasangan fon',
      layout: 'Tata letak',
      motion: 'Gerakan',
      texture: 'Tekstur',
      ornaments: 'Ornamen',
      charts: 'Gaya bagan',
    },
    hues: 'Warna utama atau aksen dalam rona ini: {hues}',
    hue: {
      red: 'merah',
      orange: 'oranye',
      yellow: 'kuning',
      green: 'hijau',
      cyan: 'sian',
      blue: 'biru',
      purple: 'ungu',
      pink: 'merah muda',
    },
    flags: {
      gradient: 'Isian gradasi',
      shadow: 'Bayangan jenis apa pun',
      'soft-shadow': 'Bayangan lembut dan kabur (bayangan bergeser dengan tepi tajam boleh)',
      glow: 'Pendar cahaya',
    },
    rounded: 'Sudut membulat',
    radius: 'Sudut membulat lebih dari {pct} % dari sisi yang lebih pendek',
  },
}
