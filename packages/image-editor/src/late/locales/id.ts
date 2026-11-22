// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Putar dengan sudut tertentu',
  rotateAngleField: 'Sudut',
  rotateAngleHint: 'Nilai positif: searah jarum jam. Nilai negatif: berlawanan arah jarum jam.',
  transform: 'Transformasi',
  adjustments: 'Penyesuaian',
  imageRotation: 'Rotasi gambar',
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
  aiFill: 'AI',
  aiFillHint:
    'Hapus objek atau noda pada gambar dengan model AI. Model diunduh saat pertama kali digunakan (sekitar 14 MB).',
  aiFillHintInApp: 'Hapus objek atau noda pada gambar dengan model AI.',
  searchCommands: 'Cari perintah',
  regions: 'Move between the top bar and the editor',
} satisfies Record<keyof typeof en, string>
