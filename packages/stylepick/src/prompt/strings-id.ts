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
  designmd: {
    title: '{name} — design system',
    intro:
      'This is the design system of this project. Every screen, page and document in it follows this file: use only these tokens and rules, and never invent new colours, fonts, sizes or effects.',
    colours: 'Colour tokens',
    lightScheme: 'Light scheme',
    darkScheme: 'Dark scheme',
    oneScheme: 'This style has one scheme only: keep these colours in dark mode too.',
    tokens: {
      bg: 'page background',
      surface: 'panels, cards and inputs',
      text: 'body text and headings',
      'text-muted': 'secondary text',
      primary: 'main colour: primary buttons, key shapes, links where they pass',
      secondary: 'second colour, in smaller areas',
      accent: 'third colour, the smallest touches',
      border: 'rules and borders',
      'on-primary': 'text and icons on the main colour',
    },
    css: 'Always use them as CSS custom properties, never as raw values in components:',
    pass: 'Text pairs that pass AA (4.5:1); use text only in these pairs:',
    pair: '{fg} on {bg}: {ratio}:1',
    typography: 'Typography',
    families: 'Use these families for every text:',
    scale: 'Type scale: ratio {ratio} on a 16 px body. Use only these sizes:',
    scaleHead: '| Level | px | rem | Token |',
    levels: {
      display: 'Display',
      h1: 'Heading 1',
      h2: 'Heading 2',
      h3: 'Heading 3',
      h4: 'Heading 4',
      body: 'Body',
      small: 'Small',
      caption: 'Caption',
    },
    weights: 'Weights: headings {heading}, body text {body}, emphasis {bold}.',
    accentWeight: 'Quotes and highlights: weight {accent}.',
    leading:
      'Line heights: headings {heading}, body text {body}, Chinese, Japanese and Korean body text {cjk}.',
    space: 'Space, shape and depth',
    spacing:
      'Spacing scale; the base step is {base} px. Every margin, gap and padding is one of these steps:',
    corners: 'Corners: small {sm}, medium {md}, large {lg}, full {full}.',
    pillCorners:
      'Buttons, inputs and chips are fully round; cards and dialogs use the large corner.',
    border: 'Border: {border}.',
    noBorder: 'Border: none; separate areas with the surface colour and space.',
    shadows: 'Shadows: {one} for raised parts, {two} for dialogs and menus.',
    noShadow: 'Shadows: none; depth comes from colour and borders only.',
    rules: 'Rules: {name} ({detail}).',
    surface: 'Surfaces: flat fills.',
    glass:
      'Surfaces: translucent panels over a blurred background (`backdrop-filter: blur(16px)`), with the border as a highlight.',
    texture: 'Texture: {texture}, over the page background only, never under small text.',
    components: 'Components',
    componentsIntro: 'Build every control from the tokens above. Every control has these states:',
    states: {
      hover: 'Hover: {hover}.',
      active: 'Active (pressed): {active}.',
      focus: 'Focus-visible: {focus}; never remove it.',
      disabled: 'Disabled: {disabled}; no hover.',
      selected: 'Selected: {selected}.',
    },
    parts: {
      primary: 'Primary button',
      secondary: 'Secondary button',
      ghost: 'Ghost button',
      input: 'Inputs and selects',
      card: 'Cards',
      nav: 'Navigation bar',
      chip: 'Tags and chips',
      link: 'Links',
      table: 'Tables',
      dialog: 'Dialogs',
      icons: 'Icons',
    },
    layout: 'Layout and responsive',
    patterns: 'Use these page patterns, and vary them from page to page:',
    grid: 'Grid: 12 columns with a {gutter} px gutter; content at most {max} px wide, centred.',
    breakpoints: 'Breakpoints:',
    steps: {
      small:
        'Below 640 px: one column; every heading steps down one level; side margins {margin} px.',
      medium: '640 to 1023 px: up to 6 columns; the navigation collapses into a menu button.',
      large: '1024 to 1279 px: 12 columns and the full navigation bar.',
      wide: '1280 px and wider: the content stays at {max} px; only the space around it grows.',
    },
    pictures: 'Pictures',
    photos: 'Photo treatment: {photos}.',
    frames: 'Frames: {name} ({detail}).',
    pattern: 'Picture prompt for an image model; replace {subject} with what the picture shows:',
    materials: 'Other materials',
    slides:
      'Slides: 1920 × 1080 px; titles {title} px (Heading 1 × 2); body text at least 24 px; one idea per slide; vary the page patterns above.',
    documents:
      'Documents: body text {body} pt; headings {h4}, {h3}, {h2} and {h1} pt; the same colours and families.',
    posters:
      'Posters: set the display size first ({display} px at 1080 px wide); everything else clearly smaller.',
    never: 'Never',
    tokensOnly: 'Never use a colour, font, size, corner or shadow that is not a token above.',
    failing: 'Never set {fg} text on {bg}: {ratio}:1 fails AA.',
  },
  forUserKind: (name, kind) => `Rancang ${KIND_ID[kind]} dengan gaya ${name}.`,
  subject:
    'Tulis setiap instruksi gambar mengikuti templat ini dengan mengganti `{subject}` menjadi satu kalimat sederhana yang menyebutkan semua elemen yang harus muncul, misalnya: “Subjek: alam benda di atas meja: teko keramik bulat, dua cangkir kecil, dan buku tertutup.” Tanpa teks, logo, atau wajah dalam gambar.',
}
