// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Lukisan',
  fit: 'Muat',
  zoomIn: 'Zum masuk',
  zoomOut: 'Zum keluar',
  layers: 'Lapisan',
  lightGround: 'Latar belakang cerah',
  darkGround: 'Latar belakang gelap',
  errorTooLarge: 'Lukisan ini terlalu besar untuk dipaparkan',
  errorUnreadable: 'Fail ini bukan lukisan DXF yang boleh dibaca oleh GladOffice',
  saveFailed: 'Lukisan ini tidak dapat disimpan dalam format ini',
  pdfTextLeftOut:
    'Sebahagian teks menggunakan aksara yang tidak dapat ditulis oleh fon PDF dan ditinggalkan',
} satisfies Record<keyof typeof en, string>
