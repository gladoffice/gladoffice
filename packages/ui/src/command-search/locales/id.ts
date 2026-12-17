// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Cari perintah',
  placeholder: 'Cari perintah',
  results: 'Perintah',
  noResults: 'Tidak ada hasil',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'Pintasan: {key}',
  contextMenu: 'Di menu klik kanan',
  unavailable: 'Saat ini tidak tersedia di sini',
  runCommand: 'Jalankan perintah',
  quickAccess: 'Akses cepat',
  saveAsType: 'Simpan sebagai {format}',
  topBar: 'Bilah atas',
} satisfies Record<keyof typeof en, string>
