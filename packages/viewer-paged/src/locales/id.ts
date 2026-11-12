// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Halaman dokumen',
  pageLabel: 'Halaman {page}',
  previousPage: 'Halaman sebelumnya',
  nextPage: 'Halaman berikutnya',
  pageNumber: 'Nomor halaman',
  pageCount: '/ {count}',
  zoomOut: 'Perkecil',
  zoomIn: 'Perbesar',
  fitWidth: 'Sesuaikan lebar',
  pageFailed: 'Halaman ini tidak dapat digambar',
  notPaged: 'File ini bukan dokumen DjVu atau XPS yang dapat dibaca',
  djvuIndirect: 'File DjVu ini menyimpan halamannya di file lain',
  xpsProtected: 'Dokumen XPS ini dilindungi dan tidak dapat dibuka',
  pdfNoText: 'PDF ini berisi gambar halaman; teksnya tidak dapat dipilih',
} satisfies Record<keyof typeof en, string>
