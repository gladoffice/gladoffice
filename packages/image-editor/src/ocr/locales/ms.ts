// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Cam teks (OCR)',
  ocrTitle: 'Cam teks',
  ocrLanguage: 'Bahasa',
  ocrArea: 'Kawasan',
  ocrAreaSelection: 'Kawasan yang dipilih',
  ocrAreaWhole: 'Seluruh imej',
  ocrRecognise: 'Cam',
  ocrRecognising: 'Sedang mengecam teks… {percent}',
  ocrResult: 'Teks yang dicam',
  ocrNothing: 'Tiada teks ditemukan.',
  ocrFailed: 'Teks tidak dapat dicam. Semak sambungan dan cuba lagi.',
  ocrCopied: 'Disalin',
  ocrAddLayers: 'Tambah sebagai lapisan teks',
} satisfies Record<keyof typeof en, string>
