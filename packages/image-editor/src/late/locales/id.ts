// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Putar dengan sudut tertentu',
  rotateAngleField: 'Sudut',
  rotateAngleHint: 'Nilai positif: searah jarum jam. Nilai negatif: berlawanan arah jarum jam.',
  transform: 'Transformasi',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Seret sudut untuk mendistorsi, Shift+seret untuk mengubah skala, seret di dalam untuk memindahkan',
  textHint: 'Ketik, lalu tekan Ctrl+Enter atau klik di luar',
  copyPressKeys: 'Papan klip tidak dapat ditulis di sini. Tekan {keys} sebagai gantinya.',
  removingBackground: 'Menghapus latar belakang…',
  magneticHint: 'Klik untuk memulai, ikuti tepi, klik ganda atau Enter untuk menutup',
  penHint: 'Klik untuk menambah titik, seret untuk titik halus; klik titik pertama untuk menutup',
  warpHint: 'Seret titik untuk melengkungkan gambar; Enter menerapkan, Esc membatalkan',
  sampleAllLayers: 'Ambil sampel semua lapisan',
  swapSides: 'Tukar lebar dan tinggi',
  foregroundToTransparent: 'Latar depan ke transparan',
  batchFailed: 'Gambar tidak dapat diekspor: {error}',
  batchProgress: '{current} dari {total}',
} satisfies Record<keyof typeof en, string>
