// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Cari arahan',
  placeholder: 'Cari arahan',
  results: 'Arahan',
  noResults: 'Tiada hasil',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'Pintasan: {key}',
  contextMenu: 'Dalam menu klik kanan',
  unavailable: 'Tidak tersedia di sini buat masa ini',
  runCommand: 'Jalankan arahan',
  quickAccess: 'Capaian pantas',
  saveAsType: 'Simpan sebagai {format}',
  topBar: 'Bar atas',
} satisfies Record<keyof typeof en, string>
