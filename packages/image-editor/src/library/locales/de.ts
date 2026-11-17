// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Kategorien',
  libraryCount: '{count, plural, one {# Bild} other {# Bilder}}',
  librarySearching: 'Suche läuft…',
  libraryClear: 'Zurücksetzen',
} satisfies Record<keyof typeof en, string>
