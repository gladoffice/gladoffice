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
  damaged: 'Soubor je zřejmě poškozený nebo nejde o video',
  noPicture: 'Tento prohlížeč nedokáže zobrazit obraz videa, ale zvuk se přehrává dál.',
  noPictureSilent: 'Tento prohlížeč nedokáže zobrazit obraz videa',
  saveFailed: 'Toto video se nepodařilo uložit v tomto formátu',
  noSound: 'Tento prohlížeč nedokáže zakódovat zvuk pro {format}: uložené video nemá zvuk',
  scaledDown:
    'Tento prohlížeč nedokáže zakódovat {format} v této velikosti videa: uloženo v rozlišení {width} × {height}',
  // English until translated
  opusSound:
    'Zvuk je ve formátu Opus, protože tento prohlížeč neumí kódovat do AAC. Některé přehrávače a aplikace ho nemusí přehrát',
  installAdvice:
    'Podporu MP4 (H.264 a AAC) přidáte spuštěním příkazu {command} v terminálu. Poté restartujte GladOffice.',
  installAdviceGeneric:
    'Chcete-li přidat podporu MP4 (H.264 a AAC), nainstalujte z vaší distribuce zásuvné moduly GStreamer ze sady „bad“ a poté restartujte GladOffice.',
} satisfies Record<keyof typeof en, string>
