// SPDX-License-Identifier: Apache-2.0
/** The fixed text of style prompts in Malay (docs/spec/stylepick.md 8.1). */
import type { PageKind, PromptStrings } from './style-prompt'

const KIND_MS: Record<PageKind, string> = {
  deck: 'pembentangan slaid',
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
  detail: 'Garisan, bentuk dan gambar',
  composition: 'Komposisi',
  pictures: 'Gambar',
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
  shapes: 'Bentuk dan bingkai gambar',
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
        ? 'gambar dipotong mengikut bentuk ini'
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
      'Jika anda boleh membuka pautan web, teliti contoh ini dahulu: contoh ini menunjukkan penggunaan gaya tersebut. Ikuti rupa visualnya (warna, tipografi, garisan, tekstur, komposisi); jangan sesekali menyalin kandungan, perkataan atau gambarnya. Jika tiada akses web, abaikan contoh ini.',
    page: 'Halaman web aktif dalam gaya ini',
    picture: 'Gambar dalam gaya ini',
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
  forUserKind: (name, kind) => `Reka ${KIND_MS[kind]} dalam gaya ${name}.`,
  guide: {
    process: 'Cara kerja',
    processLines: [
      '1. Sebelum menyusun atur, catat apa yang hendak dihasilkan, siapa yang menggunakannya dan di mana, perkara yang mesti difahami dalam tiga saat, serta satu ciri khas gaya ini yang akan diingati orang.',
      '2. Bayangkan versi yang lazim dihasilkan sesiapa sahaja, kemudian hasilkan versi yang berbeza: biarkan gaya membentuk komposisi, bukan sekadar menukar warna susun atur sedia ada.',
      '3. Gunakan kandungan sebenar yang khusus (nama, tempat, tarikh, harga). Jangan gunakan lorem ipsum, Acme atau Jane Doe, dan jangan mereka-reka testimoni, anugerah atau statistik. Ketepikan fakta yang tidak diberikan, bukannya mereka-rekanya; jangan biarkan ruang kosong atau nota “akan disahkan”.',
      '4. Semak sekali sebelum menjawab. Apabila dikaburkan, adakah unsur utama masih menarik perhatian dahulu? Bolehkah reka bentuk itu digunakan untuk subjek lain tanpa perubahan? Adakah setiap unsur mempunyai fungsi? Adakah ciri gaya itu sudah dilemahkan? Betulkan semuanya dalam satu semakan, kemudian berhenti.',
    ],
    craft: 'Mutu penghasilan',
    craftLines: [
      '- Tipografi: hanya fon di atas; setiap aras sekurang-kurangnya 1.3 kali saiz aras selepasnya; tajuk utama paling banyak tiga baris; tinggi baris teks isi 1.4 hingga 1.6 (1.6 hingga 1.8 untuk bahasa Cina, Jepun dan Korea), 45 hingga 75 aksara sebaris; tegaskan dengan ketebalan atau saiz, jangan sekadar menukar warna satu perkataan.',
      '- Ruang: satu skala (4, 8, 16, 24, 32, 48, 64, 96 px); rapat dalam kumpulan, luas antara kumpulan, lebih banyak ruang di atas tajuk berbanding di bawahnya; beberapa sisi penjajaran yang dikongsi.',
      '- Warna: ikut peranan palet di atas. Nisbah kontras teks isi sekurang-kurangnya 4.5:1 dengan latar sebenar di belakangnya, teks besar 3:1; teks di atas gambar hanya pada kawasan yang tidak sarat atau pada lapisan separa lut sinar yang memberikan kontras.',
      '- Penulisan: ringkas dan khusus, tajuk yang hanya sesuai untuk subjek ini, butang yang menyatakan fungsinya. Tiada ungkapan kosong (tingkatkan, lancar tanpa cela, bebaskan potensi, generasi baharu), tiada slogan “Bukan X. Y.”.',
      '- Gambar: gunakan medium yang sesuai dengan gaya dan satu bahasa visual; sedikit tetapi besar, setiap satu mempunyai fungsi; objek tunggal tanpa latar; jangan potong bahagian penting. Tiada teks, logo, jenama sebenar atau orang sebenar, dan tiada gambar yang dicantum daripada bentuk asas. Jika tidak dapat menghasilkan gambar, tulis arahan bagi setiap gambar mengikut pola di atas dan sediakan bingkai berlabel.',
      '- Gugurkan ciri visual lazim hasil AI kecuali jika gaya memerlukannya: label huruf besar sepenuhnya di atas setiap tajuk, “01 —” atau “02 / 06” sebagai hiasan, jalur “A · B · C”, anak panah yang ditampal pada butang, tiga kad berikon yang serupa sebaris, kad dalam kad, kecerunan ungu ke biru, kesan pendar, ikon emoji.',
      '- Kepelbagaian: ubah komposisi antara halaman dan bahagian, jangan gunakan susun atur yang sama dua kali berturut-turut; jangan secara automatik menggunakan bahagian pembuka berpusat, grid kad atau pembahagian dua bahagian sama besar.',
      '- Jika boleh melampirkan gambar, sertakan dua atau tiga gambar contoh gaya ini sebagai rujukan medium, warna dan tekstur, bukan subjeknya.',
    ],
    kind: {
      site: {
        title: 'Untuk laman web',
        lines: [
          '- Halaman responsif yang berfungsi dalam HTML dan CSS: daripada lebar 320 px hingga skrin besar tanpa tatalan mendatar, satu lajur pada telefon; teks isi 16 hingga 18 px, tiada yang di bawah 14 px; tajuk bahagian sekurang-kurangnya 32 px pada komputer.',
          '- Paparan pertama menerangkan tujuan laman dan menawarkan satu tindakan utama. Jangan terus mengikut urutan biasa bahagian pembuka utama, tiga ciri, testimoni, seruan tindakan: setiap bahagian mempunyai komposisi dan sebabnya sendiri.',
          '- Apa-apa yang menuju ke alamat ialah pautan <a href>, walaupun digayakan sebagai butang; pautan ke laman lain dibuka dalam tab baharu (rel="noopener noreferrer"). Setiap pautan dan butang mempunyai keadaan tuding dan fokus yang jelas tanpa mengubah kedudukannya atau menyembunyikan teks, kursor berbentuk tangan dan kawasan sasaran 44 px.',
          '- Dengan set palet cerah dan gelap, ikut prefers-color-scheme dan semak kontras dalam kedua-duanya.',
          '- Gerakan: singkat (150 hingga 500 ms, transform dan opacity), animasi kemunculan sekali sahaja, tiada gerakan tanpa henti; hormati prefers-reduced-motion; kandungan kelihatan tanpa JavaScript.',
          '- Garisan pemisah, titik, blok dan bingkai menggunakan CSS, bukan SVG atau gambar; ikon daripada satu set dengan ketebalan garisan yang sama; HTML semantik, teks alternatif, label di atas medan input.',
          '- Semak pada lebar 320, 390, 768 dan 1280 px.',
        ],
      },
      deck: {
        title: 'Untuk pembentangan slaid',
        lines: [
          '- Slaid pada nisbah 16:9 (1920 × 1080). Rangka dahulu: bagi setiap slaid, tentukan peranan, tajuk, mesej dalam satu ayat dan visual utama. Satu idea setiap slaid.',
          '- Tajuk menyatakan mesej (“Tempahan meningkat 28 % sejak Mei”, bukan “Tempahan”), dalam satu atau dua baris.',
          '- Pada lebar 1920 px: tajuk 56 hingga 96 px, teks isi sekurang-kurangnya 28 px, tiada yang di bawah 20 px, paling banyak kira-kira 40 perkataan setiap slaid. Pecahkan slaid yang padat, bukannya mengecilkan teksnya.',
          '- Satu grid dan sistem jidar pada semua slaid; tajuk dan unsur berulang kekal di tempat yang sama.',
          '- Sekurang-kurangnya empat jenis susun atur dalam lapan slaid, jangan gunakan susun atur yang sama dua kali berturut-turut, selang-selikan slaid padat dengan slaid yang lebih lapang.',
          '- Tiga atau lebih nombor dijadikan carta dengan label terus pada data dan nilai utama ditegaskan; langkah dijadikan carta alir; satu nombor besar boleh memenuhi satu slaid.',
          '- Setiap slaid mempunyai nota pembentang: dua hingga empat ayat tentang perkara yang hendak disampaikan.',
          '- Akhiri dengan penutup yang bermakna: tindakan, maklumat hubungan atau tarikh.',
        ],
      },
      poster: {
        title: 'Untuk poster atau risalah',
        lines: [
          '- Serahkan papan seni bersaiz tetap (contohnya A3 menegak atau 1080 × 1350 px), bukan halaman yang ditatal.',
          '- Satu unsur dominan, gambar atau tajuk utama, dan tiga aras yang jelas: tajuk utama, fakta penting, teks kecil. Keseluruhannya dapat dibaca dalam setengah saat pada lebar 300 px dan dari jarak beberapa meter.',
          '- Tajuk utama beberapa perkataan sahaja; kumpulkan tarikh, tempat dan cara menyertai di penghujung laluan pandangan.',
          '- Idea visual, bukan sekadar hiasan: gambar dan perkataan membentuk satu komposisi.',
          '- Semua unsur penting sekurang-kurangnya 5 % ke dalam dari tepi; untuk cetakan, tambah lebihan potong 3 mm dan pastikan teks kecil sekurang-kurangnya 8 pt.',
          '- Tiada teks di atas bahagian gambar yang sarat; kontras kekal jelas dalam cetakan dan cahaya siang.',
        ],
      },
      social: {
        title: 'Untuk hantaran media sosial',
        lines: [
          '- Gunakan saiz platform: 1080 × 1080, 1080 × 1350 atau 1080 × 1920 untuk cerita (jauhkan teks penting daripada 220 px di atas dan 300 px di bawah).',
          '- Hentikan tatalan dalam setengah saat: satu subjek, satu mesej, tajuk utama tiga hingga lapan perkataan pada saiz sekurang-kurangnya 80 px, tiada yang di bawah 24 px.',
          '- Karusel bermula dengan pembuka yang menarik, menyampaikan satu idea setiap slaid dan berakhir dengan langkah seterusnya; satu sistem visual, komposisi berbeza pada setiap slaid.',
          '- Kontras tinggi dan sedikit perkataan; tiada teks kecil, pautan atau kod QR yang tidak dapat digunakan dalam suapan.',
        ],
      },
      doc: {
        title: 'Untuk dokumen',
        lines: [
          '- Halaman A4 atau Letter dengan jidar 18 hingga 25 mm; teks isi 10 hingga 12 pt dengan tinggi baris kira-kira 1.45, baris sepanjang 60 hingga 75 aksara; aras tajuk dibezakan dengan jelas supaya boleh membentuk isi kandungan.',
          '- Gaya lebih menonjol pada kulit depan, tajuk, garisan pemisah dan aksen; halaman teks kekal tenang dan mudah dibaca, serta jelas apabila dicetak dalam skala kelabu.',
          '- Mulakan dengan pendahuluan ringkas yang menyatakan mesej; besarkan satu petikan atau angka penting sebagai tumpuan visual halaman.',
          '- Jadual mempunyai baris pengepala, nombor sejajar berserta unit dan tiada garisan menegak; rajah mempunyai kapsyen.',
          '- Pastikan tajuk kekal bersama teksnya, tiada sebaris teks terasing di atas atau bawah halaman; sertakan nombor halaman dan pengepala berulang.',
          '- Dalam HTML, tambah CSS cetakan (saiz dan jidar @page).',
        ],
      },
      card: {
        title: 'Untuk kad',
        lines: [
          '- Format kecil yang tetap (kad jemputan 5 × 7 in, kad ucapan, kad nama 85 × 55 mm), bahagian depan dan, jika perlu, bahagian belakang yang lebih ringkas.',
          '- Satu mesej utama; butiran penting (nama, tarikh, masa, tempat, cara membalas) dikumpulkan dan mudah dibaca, tiada yang di bawah 7 pt pada kad nama atau 9 pt pada kad lain.',
          '- Satu gambar atau hiasan khas gaya ini; komposisi berpusat sesuai untuk kad jemputan dan ucapan.',
          '- Letakkan teks 4 mm ke dalam dari garis potong dan tambah lebihan potong 3 mm untuk cetakan.',
        ],
      },
    },
  },
  subject:
    'Tulis setiap arahan gambar mengikut templat ini dengan menggantikan `{subject}` dengan satu ayat mudah yang menamakan semua unsur yang mesti kelihatan, contohnya: “Subjek: gubahan objek pegun di atas meja: teko seramik bulat, dua cawan kecil dan sebuah buku tertutup.” Tiada teks, logo atau wajah dalam gambar.',
}
