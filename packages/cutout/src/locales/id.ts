// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Hapus latar belakang',
  method: 'Metode',
  oneClick: 'Hapus sekali klik',
  byColor: 'Berdasarkan warna',
  original: 'Asli',
  result: 'Hasil',
  firstUse: 'Mengunduh sekitar {size}, hanya sekali',
  downloading: 'Mengunduh… {percent}%',
  finding: 'Mendeteksi subjek…',
  failed: '“Hapus sekali klik” tidak berfungsi di perangkat ini. Coba “Berdasarkan warna”.',
  cannotChange: 'Gambar ini tidak dapat diubah di sini.',
  colorToRemove: 'Warna yang dihapus',
  clickColor: 'Klik warna yang akan dihapus',
  tolerance: 'Toleransi',
  fromEdges: 'Hanya di tempat yang menyentuh tepi',
  apply: 'Terapkan',
  cancel: 'Batal',
  close: 'Tutup',
} satisfies Record<keyof typeof en, string>
