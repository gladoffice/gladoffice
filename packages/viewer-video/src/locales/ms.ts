// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Video',
  play: 'Main',
  pause: 'Jeda',
  frameBack: 'Bingkai sebelumnya',
  frameForward: 'Bingkai seterusnya',
  position: 'Kedudukan',
  speed: 'Kelajuan',
  volume: 'Kelantangan',
  mute: 'Redam',
  unmute: 'Nyahredam',
  fullScreen: 'Skrin penuh',
  exitFullScreen: 'Keluar dari skrin penuh',
  markStart: 'Tetapkan permulaan',
  markEnd: 'Tetapkan pengakhiran',
  clearPart: 'Kosongkan bahagian',
  part: 'Bahagian {start} – {end}',
  saveFrame: 'Simpan bingkai sebagai PNG',
  editFrame: 'Edit bingkai dalam Gambar',
  cannotPlay: 'Video ini tidak dapat dimainkan dalam pelayar ini',
  saveFailed: 'Video ini tidak dapat disimpan dalam format ini',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
