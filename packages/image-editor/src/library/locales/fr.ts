// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Catégories',
  libraryCount: '{count, plural, one {# image} many {# images} other {# images}}',
  librarySearching: 'Recherche…',
  libraryClear: 'Effacer',
} satisfies Record<keyof typeof en, string>
