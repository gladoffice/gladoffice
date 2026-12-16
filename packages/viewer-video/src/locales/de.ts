// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Video',
  play: 'Wiedergabe',
  pause: 'Pause',
  frameBack: 'Vorheriges Einzelbild',
  frameForward: 'Nächstes Einzelbild',
  position: 'Position',
  speed: 'Geschwindigkeit',
  volume: 'Lautstärke',
  mute: 'Stummschalten',
  unmute: 'Stummschaltung aufheben',
  fullScreen: 'Vollbild',
  exitFullScreen: 'Vollbild beenden',
  markStart: 'Anfang setzen',
  markEnd: 'Ende setzen',
  clearPart: 'Abschnitt zurücksetzen',
  part: 'Abschnitt {start} – {end}',
  saveFrame: 'Einzelbild als PNG speichern',
  editFrame: 'Einzelbild im Bildeditor bearbeiten',
  cannotPlay: 'Dieses Video kann in diesem Browser nicht abgespielt werden',
  damaged: 'Diese Datei scheint beschädigt oder keine Videodatei zu sein',
  noPicture:
    'Dieser Browser kann das Videobild nicht anzeigen. Der Ton wird weiterhin wiedergegeben.',
  noPictureSilent: 'Dieser Browser kann das Videobild nicht anzeigen',
  saveFailed: 'Dieses Video konnte nicht in diesem Format gespeichert werden',
  noSound:
    'Dieser Browser kann den Ton für {format} nicht kodieren: Das gespeicherte Video hat keinen Ton',
  scaledDown:
    'Dieser Browser kann {format} in dieser Videogröße nicht kodieren: Es wurde mit {width} × {height} gespeichert',
  // English until translated
  opusSound:
    'Der Ton ist in Opus codiert, weil dieser Browser kein AAC codieren kann. Manche Wiedergabeprogramme und Apps können ihn möglicherweise nicht abspielen',
  // English until translated
  gifTitle: 'Als GIF speichern',
  gifWidth: 'Breite',
  gifFrameRate: 'Bildrate',
  gifFps: '{n} fps',
  save: 'Speichern',
  cancel: 'Abbrechen',
  close: 'Schließen',
} satisfies Record<keyof typeof en, string>
