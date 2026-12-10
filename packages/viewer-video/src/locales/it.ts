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
  damaged: 'Il file sembra danneggiato o non è un video',
  noPicture:
    'Questo browser non può mostrare le immagini del video, ma l’audio continua a essere riprodotto.',
  noPictureSilent: 'Questo browser non può mostrare le immagini del video',
  saveFailed: 'Impossibile salvare questo video in questo formato',
  noSound:
    'Questo browser non riesce a codificare l’audio per {format}: il video salvato non ha audio',
  scaledDown:
    'Questo browser non riesce a codificare {format} a questa dimensione video: è stato salvato a {width} × {height}',
  // English until translated
  opusSound:
    'L’audio è in formato Opus perché questo browser non può codificare in AAC. Alcuni lettori e app potrebbero non riprodurlo',
  installAdvice:
    'Per aggiungere il supporto per MP4 (H.264 e AAC), esegui {command} in un terminale, poi riavvia GladOffice.',
  installAdviceGeneric:
    'Per aggiungere il supporto per MP4 (H.264 e AAC), installa i plugin «bad» di GStreamer della tua distribuzione, poi riavvia GladOffice.',
} satisfies Record<keyof typeof en, string>
