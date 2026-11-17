// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Categorie',
  libraryCount: '{count, plural, one {# immagine} many {# immagini} other {# immagini}}',
  librarySearching: 'Ricerca in corso…',
  libraryClear: 'Cancella',
} satisfies Record<keyof typeof en, string>
