// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Pengarang',
  authorName: 'Nama',
  authorRole: 'Peranan',
  addAuthor: 'Tambah pengarang',
  removeAuthor: 'Alih keluar',
  description: 'Perihalan',
  language: 'Bahasa',
  languageError: 'Gunakan tag bahasa seperti en atau zh-Hans, dipisahkan dengan koma.',
  limitError: 'Gunakan maksimum 100 entri, setiap satu sehingga 4,096 aksara.',
  license: 'Lesen',
  licenseError: 'Gunakan ungkapan lesen SPDX seperti CC-BY-4.0 atau MIT OR Apache-2.0.',
  licenseText: 'Teks lesen',
  source: 'Sumber',
  roleAuthor: 'Pengarang',
  roleComposer: 'Penggubah',
  roleLyricist: 'Penulis lirik',
  roleArranger: 'Penggubah susunan',
  roleArtist: 'Artis',
  roleEditor: 'Penyunting',
  roleTranslator: 'Penterjemah',
  roleIllustrator: 'Pelukis ilustrasi',
} satisfies Record<keyof typeof en, string>
