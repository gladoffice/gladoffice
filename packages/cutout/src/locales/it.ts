// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Rimuovi sfondo',
  method: 'Metodo',
  oneClick: 'Rimuovi con un clic',
  byColor: 'Per colore',
  original: 'Originale',
  result: 'Risultato',
  firstUse: 'Scarica circa {size}, una sola volta',
  downloading: 'Download in corso… {percent}%',
  finding: 'Rilevamento del soggetto…',
  failed: '«Rimuovi con un clic» non funziona su questo dispositivo. Prova «Per colore».',
  cannotChange: 'Questa immagine non può essere modificata qui.',
  colorToRemove: 'Colore da rimuovere',
  clickColor: 'Fai clic sul colore da rimuovere',
  tolerance: 'Tolleranza',
  fromEdges: 'Solo dove tocca i bordi',
  apply: 'Applica',
  cancel: 'Annulla',
  close: 'Chiudi',
} satisfies Record<keyof typeof en, string>
