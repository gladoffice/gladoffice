// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Video',
  play: 'Putar',
  pause: 'Jeda',
  frameBack: 'Frame sebelumnya',
  frameForward: 'Frame berikutnya',
  position: 'Posisi',
  speed: 'Kecepatan',
  volume: 'Volume',
  mute: 'Bisukan',
  unmute: 'Aktifkan suara',
  fullScreen: 'Layar penuh',
  exitFullScreen: 'Keluar dari layar penuh',
  markStart: 'Tetapkan awal',
  markEnd: 'Tetapkan akhir',
  clearPart: 'Hapus bagian',
  part: 'Bagian {start} – {end}',
  saveFrame: 'Simpan frame sebagai PNG',
  editFrame: 'Edit frame di Gambar',
  cannotPlay: 'Video ini tidak dapat diputar di browser ini',
  saveFailed: 'Video ini tidak dapat disimpan dalam format ini',
} satisfies Record<keyof typeof en, string>
