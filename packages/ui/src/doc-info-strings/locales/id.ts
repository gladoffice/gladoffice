// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'Daftar penulis',
  authorName: 'Nama',
  authorRole: 'Peran',
  addAuthor: 'Tambahkan penulis',
  removeAuthor: 'Hapus',
  description: 'Deskripsi',
  language: 'Bahasa',
  languageError: 'Gunakan tag bahasa seperti en atau zh-Hans, dipisahkan dengan koma.',
  limitError: 'Maksimal 100 entri dengan panjang hingga 4.096 karakter per entri.',
  license: 'Lisensi',
  licenseError: 'Gunakan ekspresi lisensi SPDX seperti CC-BY-4.0 atau MIT OR Apache-2.0.',
  licenseText: 'Teks lisensi',
  source: 'Sumber',
  roleAuthor: 'Penulis',
  roleComposer: 'Komponis',
  roleLyricist: 'Penulis lirik',
  roleArranger: 'Pengaransemen',
  roleArtist: 'Artis',
  roleEditor: 'Penyunting',
  roleTranslator: 'Penerjemah',
  roleIllustrator: 'Ilustrator',
} satisfies Record<keyof typeof en, string>
