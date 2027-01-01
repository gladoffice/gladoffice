// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Malay (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_MS: Record<PageKind, string> = {
  deck: 'pembentangan',
  poster: 'poster',
  site: 'laman web',
  doc: 'dokumen',
  social: 'hantaran media sosial',
  card: 'kad',
}

const list = (xs: string[]) =>
  xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} dan ${xs.at(-1)}`

export const PROMPT_MS: PromptStrings = {
  punct: { colon: ': ', stop: '.', space: ' ', open: ' (', close: ')' },
  look: 'Rupa visual',
  palette: 'Palet',
  type: 'Tipografi',
  detail: 'Garisan, bentuk dan imej',
  composition: 'Komposisi',
  pictures: 'Imej',
  avoid: 'Elakkan',
  accentOnly: 'Sebagai sentuhan ringan',
  picture: {
    lead: 'Gaya {name}',
    palette: 'Palet',
    roles: {
      ground: 'latar',
      text: 'goresan di latar hadapan',
      primary: 'warna utama',
      accent: 'warna aksen',
      accent2: 'sentuhan warna paling kecil',
    },
    aspect: 'Nisbah aspek: 3:2 (ubah mengikut keperluan)',
    avoid: 'Elakkan',
    exclusions: {
      text: 'teks atau huruf',
      logos: 'logo',
      watermarks: 'tera air',
      brands: 'jenama sebenar',
      people: 'orang sebenar',
    },
  },
  forKind: (name, kind) => `Hasilkan templat ${KIND_MS[kind]} dalam gaya ${name}.`,
  forUser: (name) => `Hasilkan reka bentuk dalam gaya ${name}.`,
  forAi: (name) => `Gaya: ${name}. Hasilkan reka bentuk dalam gaya ini.`,
  reference:
    'Gunakan ini sebagai rujukan, bukan peraturan wajib: kekalkan ciri utamanya dan sesuaikan butirannya dengan kandungan.',
  roles: {
    ground: 'latar halaman',
    surface: 'panel dan kad',
    text: 'teks',
    muted: 'teks sekunder',
    primary: 'warna utama: tajuk, bentuk penting, butang',
    accent: 'warna kedua pada kawasan yang lebih kecil',
    accent2: 'warna ketiga untuk sentuhan paling kecil',
    line: 'garisan pemisah dan sempadan',
  },
  lightSet: 'Halaman cerah',
  darkSet: 'Halaman gelap',
  voiceLabel: 'Nada penulisan',
  cjk: 'Untuk teks bahasa Cina, Jepun dan Korea',
  heading: 'Tajuk',
  body: 'Teks isi',
  accentFace: 'Petikan dan penegasan',
  lines: 'Garisan',
  shapes: 'Bentuk dan bingkai imej',
  photos: 'Olahan foto',
  icons: 'Ikon',
  density: 'Kepadatan',
  lineDetail: (l) =>
    [
      l.compound &&
        {
          dbl: 'garisan berganda',
          thickThin: 'garisan tebal dan nipis',
          thinThick: 'garisan nipis dan tebal',
          tri: 'garisan tiga lapis',
        }[l.compound],
      l.dash &&
        {
          dashed: 'putus-putus',
          dotted: 'bertitik',
          'dash-dot': 'sempang dan titik berselang-seli',
        }[l.dash],
      `garisan pemisah setebal ${l.px} px`,
    ]
      .filter(Boolean)
      .join(', '),
  shapeDetail: (s) =>
    [
      s.corners === 'mask'
        ? 'imej dipotong mengikut bentuk ini'
        : s.corners === 0
          ? 'bucu bersudut tepat'
          : `bucu dibulatkan dengan jejari ${Math.round(s.corners * 100)} % daripada sisi pendek`,
      s.shadow && 'bayang lembut',
      s.glow && 'kesan pendar',
      s.outlined && 'kad bergaris luar',
    ]
      .filter(Boolean)
      .join(', '),
  vary: 'Susun atur untuk digunakan berselang-seli:',
  plan: {
    deck: (l) =>
      `Rancang slaid: gunakan ${l[0]} untuk slaid pembuka, ${l[1] ?? l[0]} untuk pemisah bahagian, dan selang-selikan susun atur ${list(l)} pada slaid kandungan. Jangan gunakan susun atur yang sama pada dua slaid berturut-turut; berikan setiap slaid satu tumpuan visual yang jelas.`,
    poster: (l) =>
      `Pilih satu susun atur, ${l[0]}${l[1] ? ` atau ${l[1]}` : ''}, dan gunakannya secara konsisten: satu unsur dominan, semua unsur lain jelas lebih kecil.`,
    site: (l) =>
      `Gunakan ${l[0]} untuk bahagian pembuka utama; bahagian di bawahnya menggunakan ${list(l.slice(1).length ? l.slice(1) : l)} berselang-seli pada satu grid yang konsisten.`,
    doc: (l) =>
      `Gunakan ${l[0]} untuk kulit depan, ${l[1] ?? l[0]} untuk halaman dalam, dan ${l[2] ?? l[0]} untuk halaman sorotan.`,
    social: (l) =>
      `Satu susun atur bagi setiap hantaran, ${l[0]}; untuk satu siri, gilirkan ${list(l)}.`,
    card: (l) =>
      `Gunakan ${l[0]} untuk bahagian depan; bahagian belakang lebih ringkas, menggunakan ${l[1] ?? l[0]}.`,
  },
  examples: {
    title: 'Contoh untuk diteliti',
    intro:
      'Jika anda boleh membuka pautan web, teliti contoh ini dahulu: contoh ini menunjukkan penggunaan gaya tersebut. Ikuti rupa visualnya (warna, tipografi, garisan, tekstur, komposisi); jangan sesekali menyalin kandungan, perkataan atau imejnya. Jika tiada akses web, abaikan contoh ini.',
    page: 'Halaman web aktif dalam gaya ini',
    picture: 'Imej dalam gaya ini',
    preview: 'Reka bentuk dalam gaya ini',
    colon: ': ',
  },
  fonts: {
    title: 'Fon',
    roles: {
      heading: 'Tajuk',
      body: 'Teks isi',
      accent: 'Petikan dan penegasan',
      'zh-heading': 'Tajuk bahasa Cina',
      'zh-body': 'Teks isi bahasa Cina',
      'ja-heading': 'Tajuk bahasa Jepun',
      'ja-body': 'Teks isi bahasa Jepun',
      'ko-heading': 'Tajuk bahasa Korea',
      'ko-body': 'Teks isi bahasa Korea',
    },
    gladoffice:
      'Muatkan setiap fon daripada laman fon GladOffice: letakkan barisnya dalam <head> halaman, kemudian tetapkan font-family dalam CSS.',
    google:
      'Muatkan fon daripada Google Fonts: letakkan baris ini dalam <head> halaman, kemudian tetapkan font-family setiap fon dalam CSS.',
    googleMissing:
      'Fon ini tiada di Google Fonts, jadi muatkannya daripada laman fon GladOffice, dengan satu baris tersendiri bagi setiap fon dalam <head>:',
    download: 'Hoskan fail fon bersama halaman. Untuk setiap fon di bawah:',
    steps: [
      '1. Muat turun semua fail ZIP bagi fon itu dan nyahmampatkan semuanya ke dalam foldernya di sebelah fail halaman; simpan fail lesen di dalamnya (setiap ZIP mengandungi fail lesen yang sama).',
      '2. Letakkan barisnya dalam <head> halaman.',
      '3. Tetapkan font-family dalam CSS.',
    ],
    zip: 'Fail ZIP',
    folder: 'Folder',
    fallback:
      'Jika fon gagal dimuatkan, gunakan keluarga fon generik yang paling hampir (serif, sans-serif, monospace atau cursive, mengikut kesesuaian), jangan gunakan fon lain yang dinamakan secara khusus.',
    colon: ': ',
  },
  designmd: {
    title: '{name} — sistem reka bentuk',
    intro:
      'Ini ialah sistem reka bentuk projek ini. Setiap skrin, halaman dan dokumen dalam projek mengikut fail ini: gunakan hanya token dan peraturan ini, dan jangan sekali-kali mencipta warna, fon, saiz atau kesan baharu.',
    colours: 'Token warna',
    lightScheme: 'Tema cerah',
    darkScheme: 'Tema gelap',
    oneScheme: 'Gaya ini hanya mempunyai satu tema: kekalkan warna ini dalam mod gelap juga.',
    tokens: {
      bg: 'latar halaman',
      surface: 'panel, kad dan medan input',
      text: 'teks isi dan tajuk',
      'text-muted': 'teks sekunder',
      primary: 'warna utama: butang utama, bentuk penting, pautan di tempat kontrasnya mencukupi',
      secondary: 'warna kedua pada kawasan yang lebih kecil',
      accent: 'warna ketiga untuk sentuhan paling kecil',
      border: 'garisan pemisah dan sempadan',
      'on-primary': 'teks dan ikon pada warna utama',
    },
    css: 'Sentiasa gunakannya sebagai sifat tersuai CSS, jangan sekali-kali sebagai nilai mentah dalam komponen:',
    pass: 'Pasangan teks yang lulus AA (4.5:1); gunakan teks hanya dalam pasangan ini:',
    pair: '{fg} pada {bg}: {ratio}:1',
    typography: 'Tipografi',
    families: 'Gunakan keluarga fon ini untuk semua teks:',
    scale: 'Skala jenis: nisbah {ratio} pada teks isi 16 px. Gunakan hanya saiz ini:',
    scaleHead: '| Tahap | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Tajuk 1',
      h2: 'Tajuk 2',
      h3: 'Tajuk 3',
      h4: 'Tajuk 4',
      body: 'Teks isi',
      small: 'Kecil',
      caption: 'Kapsyen',
    },
    weights: 'Ketebalan: tajuk {heading}, teks isi {body}, penegasan {bold}.',
    accentWeight: 'Petikan dan penegasan: ketebalan {accent}.',
    leading:
      'Tinggi baris: tajuk {heading}, teks isi {body}, teks isi bahasa Cina, Jepun dan Korea {cjk}.',
    space: 'Ruang, bentuk dan kedalaman',
    spacing:
      'Skala jarak; langkah asas ialah {base} px. Setiap margin, jurang dan pelapik ialah salah satu langkah ini:',
    corners: 'Sudut: kecil {sm}, sederhana {md}, besar {lg}, bulat penuh {full}.',
    pillCorners:
      'Butang, medan input dan cip dibuat bulat penuh; kad dan dialog menggunakan sudut besar.',
    border: 'Sempadan: {border}.',
    noBorder: 'Sempadan: tiada; pisahkan kawasan dengan warna permukaan dan ruang.',
    shadows: 'Bayang: {one} untuk bahagian yang terangkat, {two} untuk dialog dan menu.',
    noShadow: 'Bayang: tiada; kedalaman datang daripada warna dan sempadan sahaja.',
    rules: 'Garisan pemisah: {name} ({detail}).',
    surface: 'Permukaan: isian rata.',
    glass:
      'Permukaan: panel lut sinar di atas latar belakang yang dikaburkan (`backdrop-filter: blur(16px)`), dengan sempadan sebagai serlahan.',
    texture:
      'Tekstur: {texture}, hanya di atas latar halaman, jangan sekali-kali di bawah teks kecil.',
    components: 'Komponen',
    componentsIntro:
      'Bina setiap kawalan daripada token di atas. Setiap kawalan mempunyai keadaan ini:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Aktif (ditekan): {active}.',
      focus: 'Focus-visible: {focus}; jangan sekali-kali dibuang.',
      disabled: 'Dinyahaktifkan: {disabled}; tanpa hover.',
      selected: 'Dipilih: {selected}.',
    },
    parts: {
      primary: 'Butang utama',
      secondary: 'Butang sekunder',
      ghost: 'Butang hantu',
      input: 'Medan input dan pilihan',
      card: 'Kad',
      nav: 'Bar navigasi',
      chip: 'Teg dan cip',
      link: 'Pautan',
      table: 'Jadual',
      dialog: 'Dialog',
      icons: 'Ikon',
    },
    layout: 'Susun atur dan responsif',
    patterns: 'Gunakan corak halaman ini dan variasikannya dari halaman ke halaman:',
    grid: 'Grid: 12 lajur dengan jurang {gutter} px; kandungan selebar {max} px paling lebar, di tengah.',
    breakpoints: 'Titik pecah:',
    steps: {
      small: 'Di bawah 640 px: satu lajur; setiap tajuk turun satu tahap; margin sisi {margin} px.',
      medium: '640 hingga 1023 px: sehingga 6 lajur; navigasi dikuncupkan menjadi butang menu.',
      large: '1024 hingga 1279 px: 12 lajur dan bar navigasi penuh.',
      wide: '1280 px ke atas: kandungan kekal pada {max} px; hanya ruang di sekelilingnya yang bertambah.',
    },
    pictures: 'Imej',
    photos: 'Olahan foto: {photos}.',
    frames: 'Bingkai: {name} ({detail}).',
    pattern:
      'Arahan imej untuk model imej; gantikan {subject} dengan apa yang ditunjukkan oleh imej:',
    materials: 'Bahan lain',
    slides:
      'Slaid: 1920 × 1080 px; tajuk {title} px (Tajuk 1 × 2); teks isi sekurang-kurangnya 24 px; satu idea setiap slaid; variasikan corak halaman di atas.',
    documents:
      'Dokumen: teks isi {body} pt; tajuk {h4}, {h3}, {h2} dan {h1} pt; warna dan keluarga fon yang sama.',
    posters:
      'Poster: tetapkan saiz display dahulu ({display} px pada lebar 1080 px); semua yang lain jelas lebih kecil.',
    never: 'Jangan sekali-kali',
    tokensOnly:
      'Jangan sekali-kali menggunakan warna, fon, saiz, sudut atau bayang yang bukan salah satu token di atas.',
    failing: 'Jangan sekali-kali meletakkan teks {fg} pada {bg}: {ratio}:1 tidak lulus AA.',
  },
  forUserKind: (name, kind) => `Reka ${KIND_MS[kind]} dalam gaya ${name}.`,
  subject:
    'Tulis setiap arahan imej mengikut templat ini dengan menggantikan `{subject}` dengan satu ayat mudah yang menamakan semua unsur yang mesti kelihatan, contohnya: “Subjek: gubahan objek pegun di atas meja: teko seramik bulat, dua cawan kecil dan sebuah buku tertutup.” Tiada teks, logo atau wajah dalam imej.',
  video: {
    intro: 'Hasilkan video dalam gaya {name}.',
    motion: 'Gerakan',
    rules: 'Video',
    personalities: {
      calm: 'Tenang: tidak tergesa-gesa dan lembut; tiada apa yang melantun. Lengkung gerakan: ease-out.',
      smooth:
        'Lancar: unsur meluncur kira-kira 12 px ke kedudukannya dan menetap tanpa terlajak. Lengkung gerakan: cubic-bezier(0.22, 1, 0.36, 1), ease-out yang kuat.',
      spring:
        'Anjal: unsur membesar daripada 96 % dengan sedikit terlajak, kemudian menetap. Lengkung gerakan: pegas.',
      'stop-motion':
        'Gerak henti: setiap gerakan dalam 4 langkah yang jelas kelihatan, seolah-olah dirakam bingkai demi bingkai; setiap unsur mendarat dengan kecondongan rawak sehingga 1°.',
      showcase:
        'Serlahan: satu gerakan tanda khas membawa seluruh tenaga; semua yang lain kekal tenang. Lengkung gerakan: cubic-bezier(0.22, 1, 0.36, 1).',
    },
    parts: {
      heading: 'Tajuk dan nombor',
      text: 'Teks dan butang',
      picture: 'Imej',
      other: 'Ikon, carta dan bentuk',
    },
    entrance: '{part} masuk: {effect}, {ms} ms ({frames} bingkai)',
    stagger:
      'Beza masa {ms} ms ({frames} bingkai), merebak ke luar daripada perkara yang mencetuskan gerakan; setiap unsur bermula apabila unsur sebelumnya sudah sepertiga selesai.',
    exit: 'Keluar {min}–{max} ms, 40–50 % lebih singkat daripada kemasukan dan makin laju, atau pergi bersama kamera; jangan sekali-kali pudar selepas berhenti.',
    emphasis: 'Penegasan: {effect}, sekali sahaja, pada nombor utama atau seruan tindakan.',
    noEmphasis: 'Penegasan melalui saiz dan warna, bukan melalui gerakan.',
    transition:
      'Peralihan ciri khas daripada medium gaya itu sendiri (kertas yang dilipat atau koyak, dakwat yang meresap, foto yang terbuka melalui sebuah objek di dalamnya): {effect}, {ms} ms ({frames} bingkai), pada potongan yang paling penting.',
    effects: {
      fade: 'muncul perlahan',
      'fly-up': 'naik ke kedudukannya dari bawah',
      'fly-left': 'menggelongsor masuk dari kiri',
      zoom: 'membesar dari saiz sedikit lebih kecil',
      wipe: 'tersapu masuk',
      typewriter: 'ditaip huruf demi huruf',
      pulse: 'satu denyutan',
      grow: 'membesar sedikit kemudian menetap',
      teeter: 'goyangan kecil dari sisi ke sisi',
      spin: 'satu pusingan penuh',
    },
    transitions: {
      fade: 'warna latar melimpah keluar daripada sebuah objek pada skrin lalu surut ke syot seterusnya',
      dissolve: 'potongan padanan pada bentuk atau warna yang dikongsi oleh kedua-dua syot',
      push: 'syot seterusnya menolak syot lama keluar ke arah yang sudah dituju oleh benda-benda',
      wipe: 'sapuan dengan bentuk daripada dunia dalam gambar (tepi halaman, satu sapuan berus, objek yang melintasi bingkai)',
      zoom: 'kamera menembusi sebuah objek (tingkap, huruf, titik) masuk ke syot seterusnya',
      cover:
        'syot seterusnya menggelongsor menutupi syot lama, mengekori objek yang melintasi bingkai',
      uncover:
        'syot lama menggelongsor pergi seperti halaman atau kad untuk menyingkap syot seterusnya',
      split: 'bingkai terbelah terbuka sepanjang satu garisan dalam gambar',
      morph: 'unsur yang dikongsi berpindah ke tempat barunya',
      circle: 'iris yang terbuka daripada sebuah objek pada skrin (matahari, titik, kanta)',
    },
    frame:
      'Saiz video: 16:9 (1920 × 1080) atau 9:16 (1080 × 1920), 30 fps. Letakkan teks dan wajah dalam kawasan selamat, 5 % ke dalam dari setiap tepi; dalam 9:16, kosongkan juga 15 % di bahagian atas dan 20 % di bahagian bawah, tempat aplikasi meletakkan butangnya.',
    shots:
      'Syot sepanjang {min}–{max} s; setiap syot menyatakan apa yang dilakukan subjek (dengan kata kerja tindakan: "muncul" bukan salah satunya). Variasikan susun atur di atas dari syot ke syot.',
    subject:
      'Rakamkan satu subjek, bukan satu halaman: {subject}. Subjek itu beraksi dalam setiap syot (bergerak, berputar, condong, mendarat) dan memandu mata merentasi potongan; sekurang-kurangnya separuh daripada syot ada sesuatu yang berputar.',
    subjects: {
      photo: 'keratan satu benda sebenar daripada foto (bot, cawan, basikal)',
      painting: 'satu objek yang dilukis (bot, buah, burung)',
      drawing: 'satu objek lukisan garisan yang melukis dirinya sendiri',
      print: 'satu motif cetakan, dipotong seperti blok cetak atau setem (burung, kunci, matahari)',
      craft: 'satu objek kertas atau kraf (burung kertas guntingan, bot lipatan, hati jahitan)',
      digital: 'satu objek vektor rata atau piktogram',
      'art-movement': 'satu objek yang dilukis dalam bentuk tersendiri aliran itu',
      'east-asian': 'satu objek yang dilukis dengan berus (ikan, ranting, bulan)',
      'world-folk': 'satu motif rakyat (burung, bunga, figura)',
      design:
        'satu objek geometri yang berkelakuan seperti benda sebenar (cakera dan pemegang: kuali yang diangkat, dicondongkan dan diletakkan)',
      animation: 'satu watak atau prop yang dilukis dalam gaya itu',
      genre: 'satu objek lambang genre itu',
      literature: 'satu objek dari dunia cerita itu (buku, lampu, surat)',
      profession: 'satu alat atau produk pekerjaan itu',
      'world-contemporary': 'satu objek dari jalanan dan skrin budaya itu',
    },
    craft: {
      photo:
        'Biarkan lensa yang bergerak: tolak masuk perlahan, meluncur melepasi benda dekat yang di luar fokus, alihkan fokus dari dekat ke jauh. Foto yang sekadar membesar nampak seperti slaid: pisahkan subjek daripada latar dan gerakkan kedua-duanya pada kelajuan berbeza. Bunyi: tempat itu sendiri (angin, jalan, bilik), tangan pada benda, paling banyak satu klik pengatup.',
      print:
        'Bina gambar seperti mesin cetak: satu dakwat rata setiap kali, tersasar sedikit daripada daftar, kemudian ditekan; helaian terangkat, terbalik dan bertindan di bawah kamera yang tegak lurus dengan kertas. Bayang lembut dan sinaran menukar dakwat menjadi cahaya: tinggalkannya, biar warna muncul penuh. Bunyi: penggelek, dentum mesin tekan, kertas menggelongsor dan koyak.',
      'east-asian':
        'Biarkan bahagian kosong gambar berlakon: kamera menyusurinya seperti tangan membuka gulungan lukisan, dan kabus, air atau latar polos menyambung dua tempat. Hiasan dari tepi ke tepi tidak memberi mata arah: gerakkan satu benda sahaja di ruang terbuka dan biarkan ia tenang sebelum potongan. Bunyi: satu petikan tali atau ketukan kayu dikelilingi sunyi, air, kertas.',
      painting:
        'Biarkan cat membuat perubahan: satu sapuan meletakkan bentuk, lapisan cair merebak, satu warna menyelinap ke bawah jirannya; kamera menghampiri permukaan, sama ada anyaman, rabung atau kilat. Tekstur yang merayap pada bentuk bergerak nampak seperti penapis: tetapkan butiran pada latar dan sapuan pada objeknya. Bunyi: bulu berus, air, kain pada permukaan.',
      drawing:
        'Biarkan coretan muncul seperti tangan membuatnya (garis, titik, gosokan, tompokan), bentuk utama sebelum butiran, kamera dekat tempat ia jatuh. Lukisan yang terlakar di mana-mana serentak nampak buatan mesin: biar satu tempat mendahului. Garisan makhluk hidup boleh menggeletar dari lukisan ke lukisan; kertasnya diam. Bunyi: alat pada permukaannya.',
      craft:
        'Gerakkan cebisan seperti jari: gelongsor, lipat, putar pada engsel, letakkan, dengan rehat singkat apabila tangan melepaskan; kamera rendah dan dekat. Cebisan yang meluncur tanpa berat nampak ditampal: kekalkan satu lampu tetap, di depan atau belakang, yang membalas setiap gerakan, dan biar kertas berkedut, benang tegang, tanah liat kemek. Bunyi: bahan disentuh, dilipat, diketuk.',
      digital:
        'Bergeraklah mengikut peraturan yang membina gambar: piksel melompat satu sel penuh, aksara bertukar di tempatnya, garis luar melentur pada titiknya, bongkah berputar di bawah satu cahaya tetap. Piksel atau aksara yang berputar atau berskala lancar merosakkan grid: lukis semula pada setiap langkah dan pan mengikut sel penuh; di tempat lain kamera boleh meluncur. Bunyi: nada pendek jernih, klik kekunci, dengung rendah.',
      'art-movement':
        'Gerakkan idea aliran itu sendiri: satah melintasi satu sama lain, titik berkumpul menjadi bentuk, susuk bervolum berpusing dalam satu cahaya serong. Lukisan terkenal dengan zum perlahan ialah slaid muzium: bina babak baharu daripada jenis bentuknya dan biar ia beraksi satu demi satu. Bunyi: alat pada permukaannya, serta satu alat muzik atau bunyi zaman itu.',
      'world-folk':
        'Biarkan corak dibuat di depan mata: ia tumbuh mengikut urutan ditenun, disulam, diukir atau dicat, kamera mengikut bingkai lalu berundur ke keseluruhan. Motif yang dibengkokkan atau dicampur dengan wilayah lain hilang maknanya: gerakkannya utuh dan kekalkan simetri. Bunyi: alat tenun, jarum, pahat atau berus sedang bekerja, halaman rumah di belakang.',
      design:
        'Bergeraklah secara binaan: bahagian meluncur pada paksi susun atur, terkunci, terbelah, berputar pada pangsi sebenar; kamera bergerak lurus di sepanjang tepi atau menaiki dinding. Apabila semua bergerak, susunan hilang: gerakkan satu, biar yang lain menyambut, dan tamatkan syot pada bingkai yang layak jadi poster. Bunyi: klik kering, selak, kayu, kaca atau keluli.',
      animation:
        'Bergerak dari pose ke pose: ancang kecil, perubahan pantas, kemudian rehat ketika hanya mata, rambut atau kain bergerak, sementara latar meluncur pada rentaknya sendiri. Watak yang dilicinkan sama rata nampak terapung: biar berat mendahului dan bahagian longgar menyusul. Tanpa watak, tanda melompat dan berubah dari bingkai ke bingkai. Bunyi: langkah, kain, satu hentakan tepat setiap sentuhan.',
      genre:
        'Biarkan cahaya membina suasana sebelum sebarang objek: ia menyapu, berkilau, berkelip atau padam, dan subjek menyambutnya; kamera menemui benda dari balik penjuru atau menyusuri jejak. Semua prop genre serentak ialah kedai kostum: beri setiap syot satu petunjuk, yang lain di luar bingkai. Bunyi: bilik atau cuaca, kemudian satu bunyi yang belum dijelaskan.',
      literature:
        'Ceritakan melalui apa yang ditinggalkan orang: pintu renggang, wap di atas cawan, lampu yang padam; kamera bergerak dari butiran kecil ke maknanya, dan potongan menjawab soalan atau menangguhkannya. Gambar yang mengulang perkataan di sebelahnya tidak menambah apa-apa: tunjukkan detik sebelum atau selepasnya. Bunyi: muka surat, pena, tapak kaki di bilik sebelah, lalu sunyi.',
      profession:
        'Tunjukkan kerja mengikut urutan sebenar: alat mencengkam, melakukan satu perkara tepat, dan hasilnya kekal kelihatan; kamera dari meja kerja ke titik sentuh dan kembali. Jabat tangan dan ikon terapung sesuai untuk mana-mana bidang: rakam satu gerak yang hanya dibuat bidang ini, dalam cahaya tempat kerjanya. Bunyi: alat itu pada bahannya, bilik yang sedang bekerja.',
      'world-contemporary':
        'Bergeraklah seperti tempat itu: papan tanda menyala sebahagian demi sebahagian, panel berlukis bergolek lalu, pintu gulung diangkat, label ditepek; kamera berjalan pada paras mata dan berhenti pada satu benda. Longgokan simbol negara ialah gerai cenderamata: pilih satu objek harian, biar warna dan hausnya memberitahu tempat. Bunyi: trafik, suara orang, radio di dalam rumah.',
    },
  },
  check: {
    strongest:
      'Gunakan ciri gaya yang paling menonjol pada satu perkara yang patut dilihat dahulu; kekalkan teks isi dan butiran kecil ringkas serta mudah dibaca.',
    share: 'kira-kira {pct} %',
    ratio: 'Skala tipografi: setiap saiz {ratio} kali saiz di bawahnya.',
    tiers: {
      display: 'Teks paparan',
      heading: 'Tajuk',
      label: 'Label',
      body: 'Teks isi',
    },
    cases: {
      upper: 'huruf besar',
      lower: 'huruf kecil',
      title: 'huruf besar pada kata utama',
      sentence: 'huruf besar pada awal ayat',
      'small-caps': 'huruf besar bersaiz kecil',
    },
    tier: '{tier}: {case}, jarak huruf {tracking} em, tinggi baris {leading}',
    title: 'Sebelum selesai, semak perkara berikut:',
    colours: 'Hanya warna ini:',
    shares: 'Hanya warna dan perkadaran ini:',
    fonts: 'Gunakan fon dan ketebalan ini sahaja: {fonts}.',
    pairs: 'Teks isi hanya menggunakan pasangan warna ini (4.5:1):',
    large:
      'Tajuk dan teks besar juga boleh menggunakan pasangan berikut dengan nisbah sekurang-kurangnya 3:1:',
    pair: '{fg} pada {bg} ({ratio}:1)',
    buttons:
      'Label butang pada {bg}: tiada warna yang mencapai 4.5:1; pilihan terbaik ialah {fg} pada {ratio}:1, jadi besarkan dan tebalkan label.',
    avoid: 'Jangan gunakan berikut',
    preview:
      'Jika hasil boleh dipratonton atau dirender, lihat hasilnya dan betulkan apa-apa yang melanggar senarai ini.',
  },
  never: {
    items: {
      colour: 'Set warna',
      fonts: 'Padanan fon',
      layout: 'Susun atur',
      motion: 'Gerakan',
      texture: 'Tekstur',
      ornaments: 'Hiasan',
      charts: 'Gaya carta',
    },
    hues: 'Warna utama atau aksen dalam rona ini: {hues}',
    hue: {
      red: 'merah',
      orange: 'jingga',
      yellow: 'kuning',
      green: 'hijau',
      cyan: 'sian',
      blue: 'biru',
      purple: 'ungu',
      pink: 'merah jambu',
    },
    flags: {
      gradient: 'Isian kecerunan',
      shadow: 'Sebarang jenis bayang',
      'soft-shadow': 'Bayang lembut dan kabur (bayang tajam yang dianjak dibenarkan)',
      glow: 'Pendar cahaya',
    },
    rounded: 'Sudut bulat',
    radius: 'Sudut dibulatkan melebihi {pct} % daripada sisi yang lebih pendek',
  },
}
