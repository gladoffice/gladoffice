// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Video',
  play: 'Přehrát',
  pause: 'Pozastavit',
  frameBack: 'Předchozí snímek',
  frameForward: 'Další snímek',
  position: 'Pozice',
  speed: 'Rychlost',
  volume: 'Hlasitost',
  mute: 'Ztlumit',
  unmute: 'Zrušit ztlumení',
  fullScreen: 'Celá obrazovka',
  exitFullScreen: 'Ukončit režim celé obrazovky',
  markStart: 'Nastavit začátek',
  markEnd: 'Nastavit konec',
  clearPart: 'Zrušit úsek',
  part: 'Úsek {start} – {end}',
  saveFrame: 'Uložit snímek jako PNG',
  editFrame: 'Upravit snímek v editoru obrázků',
  cannotPlay: 'Toto video nelze v tomto prohlížeči přehrát',
  saveFailed: 'Toto video se nepodařilo uložit v tomto formátu',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
