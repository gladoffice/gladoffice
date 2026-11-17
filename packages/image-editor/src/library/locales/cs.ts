// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Kategorie',
  libraryCount:
    '{count, plural, one {# obrázek} few {# obrázky} many {# obrázku} other {# obrázků}}',
  librarySearching: 'Hledá se…',
  libraryClear: 'Vymazat',
} satisfies Record<keyof typeof en, string>
