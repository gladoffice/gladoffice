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
  saveFailed: 'Dieses Video konnte nicht in diesem Format gespeichert werden',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
