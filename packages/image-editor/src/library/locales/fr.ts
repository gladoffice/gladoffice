// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Catégories',
  count: '{count, plural, one {# image} many {# images} other {# images}}',
  searching: 'Recherche…',
  clear: 'Effacer',
} satisfies Record<keyof typeof en, string>
