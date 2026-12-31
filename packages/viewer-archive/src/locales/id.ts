// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Isi arsip',
  filter: 'Filter',
  extract: 'Ekstrak',
  extractAll: 'Ekstrak semua',
  name: 'Nama',
  size: 'Ukuran',
  packed: 'Terkompresi',
  modified: 'Diubah',
  empty: 'Arsip ini kosong.',
  noMatch: 'Tidak ada entri yang cocok.',
  tooLarge: 'Terlalu besar untuk diekstrak',
  unpacking: 'Mengekstrak {name}…',
  extracting: 'Mengekstrak {done} dari {total}…',
  extracted: '{count, plural, other {# file diekstrak.}}',
  encrypted: 'Arsip ini terenkripsi dan tidak dapat dibuka.',
  rar: 'Arsip RAR tidak didukung.',
  unknown: 'File ini bukan arsip yang dapat dibaca GladOffice.',
  corrupt: 'Arsip rusak dan tidak dapat dibaca.',
  method: 'Entri ini dikompresi dengan cara yang tidak dapat diekstrak GladOffice.',
  tooLargeEntry: 'Entri ini terlalu besar untuk diekstrak.',
  tooLargeArchive: 'Arsip ini terlalu besar untuk dibuka.',
  skipped: '{count, plural, other {# entri tidak dapat diekstrak dan dilewati:}} {names}',
} satisfies Record<keyof typeof en, string>
