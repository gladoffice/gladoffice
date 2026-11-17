// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Kategorie',
  count: '{count, plural, one {# obraz} few {# obrazy} many {# obrazów} other {# obrazu}}',
  searching: 'Wyszukiwanie…',
  clear: 'Wyczyść',
} satisfies Record<keyof typeof en, string>
