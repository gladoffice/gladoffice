// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Categorie',
  count: '{count, plural, one {# immagine} many {# immagini} other {# immagini}}',
  searching: 'Ricerca in corso…',
  clear: 'Cancella',
} satisfies Record<keyof typeof en, string>
