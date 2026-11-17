// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Categorieën',
  count: '{count, plural, one {# afbeelding} other {# afbeeldingen}}',
  searching: 'Zoeken…',
  clear: 'Wissen',
} satisfies Record<keyof typeof en, string>
