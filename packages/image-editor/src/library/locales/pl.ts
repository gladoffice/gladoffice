// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Kategorie',
  libraryCount: '{count, plural, one {# obraz} few {# obrazy} many {# obrazów} other {# obrazu}}',
  librarySearching: 'Wyszukiwanie…',
  libraryClear: 'Wyczyść',
} satisfies Record<keyof typeof en, string>
