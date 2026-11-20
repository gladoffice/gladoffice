// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Putar mengikut sudut',
  rotateAngleField: 'Sudut',
  rotateAngleHint:
    'Sudut positif memutarkan objek mengikut arah jam; sudut negatif melawan arah jam.',
  transform: 'Transformasi',
  adjustments: 'Adjustments',
  imageRotation: 'Image rotation',
  searchCommands: 'Search commands',
  transformHint: 'Seret sudut untuk memesongkan, Shift+seret untuk menskala, seret di dalam untuk mengalihkan',
  textHint: 'Taip, kemudian tekan Ctrl+Enter atau klik di luar',
  copyPressKeys: 'Papan keratan tidak boleh ditulis di sini. Tekan {keys} sebagai gantinya.',
  removingBackground: 'Mengalih keluar latar belakang…',
  magneticHint: 'Klik untuk bermula, ikut tepi, klik dua kali atau Enter untuk menutup',
  penHint: 'Klik untuk menambah titik, seret untuk titik licin; klik titik pertama untuk menutup',
  warpHint: 'Seret titik untuk melengkungkan imej; Enter menggunakan, Esc membatalkan',
  sampleAllLayers: 'Sampel semua lapisan',
  swapSides: 'Tukar lebar dan tinggi',
  foregroundToTransparent: 'Latar depan ke lut sinar',
  batchFailed: 'Imej tidak dapat dieksport: {error}',
  batchProgress: '{current} daripada {total}',
} satisfies Record<keyof typeof en, string>
