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
  editFrame: 'Edit bingkai dalam Imej',
  cannotPlay: 'Video ini tidak dapat dimainkan dalam pelayar ini',
  damaged: 'Fail ini mungkin rosak atau bukan fail video',
  noPicture: 'Pelayar ini tidak dapat memaparkan imej video ini, tetapi audio masih dimainkan',
  noPictureSilent: 'Pelayar ini tidak dapat memaparkan imej video ini',
  saveFailed: 'Video ini tidak dapat disimpan dalam format ini',
  noSound: 'Pelayar ini tidak dapat mengekod audio untuk {format}: video yang disimpan tiada audio',
  scaledDown:
    'Pelayar ini tidak dapat mengekod {format} pada saiz video ini: disimpan pada {width} × {height}',
  // English until translated
  opusSound:
    'The sound is Opus because this browser cannot encode AAC; some players and apps may not play it',
} satisfies Record<keyof typeof en, string>
