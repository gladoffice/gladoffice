// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Halaman dokumen',
  pageLabel: 'Halaman {page}',
  previousPage: 'Halaman sebelumnya',
  nextPage: 'Halaman seterusnya',
  pageNumber: 'Nombor halaman',
  pageCount: '/ {count}',
  zoomOut: 'Zum keluar',
  zoomIn: 'Zum masuk',
  fitWidth: 'Muat pada lebar',
  pageFailed: 'Halaman ini tidak dapat dilukis',
  notPaged: 'Fail ini bukan dokumen DjVu atau XPS yang boleh dibaca',
  djvuIndirect: 'Fail DjVu ini menyimpan halamannya dalam fail lain',
  xpsProtected: 'Dokumen XPS ini dilindungi dan tidak boleh dibuka',
  pdfNoText: 'PDF ini mengandungi gambar halaman; teksnya tidak boleh dipilih',
} satisfies Record<keyof typeof en, string>
