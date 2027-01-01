// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'Genera un’immagine',
  fillTitle: 'Riempimento generativo',
  prompt: 'Descrivi l’immagine',
  fillPrompt: 'Descrivi cosa inserire nella selezione',
  shape: 'Forma',
  fromFrame: 'La forma della cornice',
  landscape: 'Orizzontale',
  square: 'Quadrata',
  portrait: 'Verticale',
  model: 'ID del modello',
  cost: 'Genera invia la descrizione a {provider}, il tuo fornitore AI, che ti addebita l’immagine.',
  fillCost:
    'Genera invia la descrizione e la parte dell’immagine intorno alla selezione a {provider}, il tuo fornitore AI, che ti addebita l’immagine.',
  generate: 'Genera',
  cancel: 'Annulla',
  close: 'Chiudi',
  started: 'Generazione dell’immagine…',
  working:
    'Generazione dell’immagine… {seconds} s. {provider} potrebbe addebitartela anche se annulli.',
  refused:
    '{provider} ha rifiutato questa descrizione in base alle sue regole sui contenuti. Modificala e riprova.',
  noPicture:
    '{provider} non ha inviato alcuna immagine. Forse ha rifiutato la descrizione: modificala e riprova.',
  changed:
    'Le impostazioni AI sono cambiate, quindi non è stato inviato nulla. Chiudi questa finestra e riprova.',
  change: 'Modifica l’immagine presente',
  changePrompt: 'Descrivi cosa cambiare',
  changeCost:
    'Genera invia la descrizione e l’immagine presente, ritagliata com’è ma senza filtri e forma, a {provider}, il tuo fornitore AI, che ti addebita l’immagine.',
  count: 'Immagini tra cui scegliere',
  each: '{provider} ti addebita ogni immagine.',
  choose: 'Scegli l’immagine da usare. Le altre non vengono conservate, e Annulla le scarta tutte.',
  option: 'Immagine {number}',
  unreadable: 'Impossibile leggere questa immagine, quindi non è stato inviato nulla.',
} satisfies PictureStrings
