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
  forUserKind: (name, kind) => `Reka ${KIND_MS[kind]} dalam gaya ${name}.`,
  subject:
    'Tulis setiap arahan gambar mengikut templat ini dengan menggantikan `{subject}` dengan satu ayat mudah yang menamakan semua unsur yang mesti kelihatan, contohnya: “Subjek: gubahan objek pegun di atas meja: teko seramik bulat, dua cawan kecil dan sebuah buku tertutup.” Tiada teks, logo atau wajah dalam gambar.',
}
