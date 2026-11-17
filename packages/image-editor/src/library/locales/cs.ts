// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Kategorie',
  count: '{count, plural, one {# obrázek} few {# obrázky} many {# obrázku} other {# obrázků}}',
  searching: 'Hledá se…',
  clear: 'Vymazat',
} satisfies Record<keyof typeof en, string>
