// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Categorieën',
  libraryCount: '{count, plural, one {# afbeelding} other {# afbeeldingen}}',
  librarySearching: 'Zoeken…',
  libraryClear: 'Wissen',
} satisfies Record<keyof typeof en, string>
