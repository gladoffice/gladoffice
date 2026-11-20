// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Kenali teks (OCR)',
  ocrTitle: 'Kenali teks',
  ocrLanguage: 'Bahasa',
  ocrArea: 'Area',
  ocrAreaSelection: 'Area terpilih',
  ocrAreaWhole: 'Seluruh gambar',
  ocrRecognise: 'Kenali',
  ocrRecognising: 'Mengenali teks… {percent}',
  ocrResult: 'Teks yang dikenali',
  ocrNothing: 'Tidak ditemukan teks.',
  ocrFailed: 'Teks tidak dapat dikenali. Periksa koneksi, lalu coba lagi.',
  ocrCopied: 'Disalin',
  ocrAddLayers: 'Tambahkan sebagai lapisan teks',
} satisfies Record<keyof typeof en, string>
