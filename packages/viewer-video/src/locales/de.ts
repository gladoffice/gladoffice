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
  damaged: 'Die Datei scheint beschädigt zu sein oder ist kein Video.',
  noPicture: 'Dieser Browser kann das Videobild nicht anzeigen. Der Ton wird weiterhin abgespielt.',
  noPictureSilent: 'Dieser Browser kann das Videobild nicht anzeigen.',
  saveFailed: 'Dieses Video konnte nicht in diesem Format gespeichert werden',
  noSound:
    'Dieser Browser kann den Ton für {format} nicht kodieren: Das gespeicherte Video hat keinen Ton',
  scaledDown:
    'Dieser Browser kann {format} in dieser Videogröße nicht kodieren: Es wurde mit {width} × {height} gespeichert',
} satisfies Record<keyof typeof en, string>
