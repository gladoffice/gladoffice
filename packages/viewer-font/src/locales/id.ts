// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  sections: 'Tampilan font',
  info: 'Info',
  sample: 'Contoh',
  glyphs: 'Glif',
  family: 'Keluarga',
  style: 'Gaya',
  version: 'Versi',
  designer: 'Desainer',
  license: 'Lisensi',
  glyphCount: 'Glif',
  unitsPerEm: 'Unit per em',
  scripts: 'Aksara',
  axes: 'Sumbu variabel',
  sampleText: 'Teks contoh',
  sampleDefault:
    'Muharjo seorang xenofobia universal yang takut pada warga jazirah, contohnya Qatar',
  noGlyphs: 'Font ini tidak memetakan karakter apa pun.',
  copied: '{char} disalin',
  unknown: 'File ini bukan font yang dapat dibaca GladOffice.',
  collection: 'Koleksi font tidak didukung.',
  corrupt: 'Font rusak dan tidak dapat dibaca.',
} satisfies Record<keyof typeof en, string>
