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
  damaged: 'Berkas ini tampaknya rusak atau bukan video',
  noPicture:
    'Peramban ini tidak dapat menampilkan gambar video ini, tetapi suaranya tetap terdengar',
  noPictureSilent: 'Peramban ini tidak dapat menampilkan gambar video ini',
  saveFailed: 'Video ini tidak dapat disimpan dalam format ini',
  noSound:
    'Browser ini tidak dapat mengenkode audio untuk {format}: video yang disimpan tidak memiliki audio',
  scaledDown:
    'Browser ini tidak dapat mengenkode {format} pada ukuran video ini: disimpan dengan ukuran {width} × {height}',
  // English until translated
  opusSound:
    'Audio menggunakan Opus karena peramban ini tidak dapat mengodekan AAC. Beberapa pemutar dan aplikasi mungkin tidak dapat memutarnya',
  installAdvice:
    'Untuk menambahkan dukungan MP4 (H.264 dan AAC), jalankan {command} di terminal, lalu mulai ulang GladOffice.',
  installAdviceGeneric:
    'Untuk menambahkan dukungan MP4 (H.264 dan AAC), pasang plugin GStreamer “bad” dari distribusi Linux Anda, lalu mulai ulang GladOffice.',
} satisfies Record<keyof typeof en, string>
