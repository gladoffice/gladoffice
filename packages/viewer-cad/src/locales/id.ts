// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Gambar teknik',
  fit: 'Pas',
  zoomIn: 'Perbesar',
  zoomOut: 'Perkecil',
  layers: 'Lapisan',
  lightGround: 'Latar belakang terang',
  darkGround: 'Latar belakang gelap',
  errorTooLarge: 'Gambar teknik ini terlalu besar untuk ditampilkan',
  errorUnreadable: 'File ini bukan gambar teknik DXF yang dapat dibaca GladOffice',
  saveFailed: 'Gambar teknik ini tidak dapat disimpan dalam format ini',
  pdfTextLeftOut:
    'Sebagian teks memakai karakter yang tidak dapat ditulis oleh font PDF dan dilewati',
} satisfies Record<keyof typeof en, string>
