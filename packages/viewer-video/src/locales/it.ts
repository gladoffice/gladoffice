// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'Video',
  play: 'Riproduci',
  pause: 'Pausa',
  frameBack: 'Fotogramma precedente',
  frameForward: 'Fotogramma successivo',
  position: 'Posizione',
  speed: 'Velocità',
  volume: 'Volume',
  mute: 'Disattiva audio',
  unmute: 'Riattiva audio',
  fullScreen: 'Schermo intero',
  exitFullScreen: 'Esci da schermo intero',
  markStart: 'Imposta inizio',
  markEnd: 'Imposta fine',
  clearPart: 'Cancella parte',
  part: 'Parte {start} – {end}',
  saveFrame: 'Salva fotogramma come PNG',
  editFrame: 'Modifica fotogramma in Immagine',
  cannotPlay: 'Questo video non può essere riprodotto in questo browser',
  saveFailed: 'Impossibile salvare questo video in questo formato',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
