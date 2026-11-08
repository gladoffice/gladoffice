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
  subject:
    'Tulis setiap instruksi gambar mengikuti templat ini dengan mengganti `{subject}` menjadi satu kalimat sederhana yang menyebutkan semua elemen yang harus muncul, misalnya: “Subjek: alam benda di atas meja: teko keramik bulat, dua cangkir kecil, dan buku tertutup.” Tanpa teks, logo, atau wajah dalam gambar.',
}
