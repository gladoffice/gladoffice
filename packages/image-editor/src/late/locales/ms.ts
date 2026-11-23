// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Putar mengikut sudut',
  rotateAngleField: 'Sudut',
  rotateAngleHint:
    'Sudut positif memutarkan objek mengikut arah jam; sudut negatif melawan arah jam.',
  transform: 'Transformasi',
  adjustments: 'Pelarasan',
  imageRotation: 'Putaran imej',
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
  aiFill: 'AI',
  aiFillHint:
    'Buang objek atau cela pada imej menggunakan model AI. Model akan dimuat turun ketika digunakan buat kali pertama (kira-kira 14 MB).',
  aiFillHintInApp: 'Buang objek atau cela pada imej menggunakan model AI.',
  searchCommands: 'Cari arahan',
  regions: 'Beralih antara bar atas dengan editor',
  fontOnDevice: 'Pada peranti ini',
  fontGladOffice: 'Fon GladOffice',
  fontInDocument: 'Dalam dokumen ini',
  fontShowAll: 'Tunjukkan semua fon pada peranti ini',
  fontUnavailable: 'Tidak tersedia pada peranti ini',
  fontSearch: 'Cari {count} fon…',
  fontNoMatch: 'Tiada fon yang sepadan',
} satisfies Record<keyof typeof en, string>
