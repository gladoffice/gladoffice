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
  damaged: 'This file looks damaged or is not a video',
  noPicture: "This browser cannot show this video's picture; the sound still plays",
  noPictureSilent: "This browser cannot show this video's picture",
  saveFailed: 'Impossibile salvare questo video in questo formato',
  noSound:
    'Questo browser non riesce a codificare l’audio per {format}: il video salvato non ha audio',
  scaledDown:
    'Questo browser non riesce a codificare {format} a questa dimensione video: è stato salvato a {width} × {height}',
} satisfies Record<keyof typeof en, string>
