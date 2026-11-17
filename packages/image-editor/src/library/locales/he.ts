// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'קטגוריות',
  count: '{count, plural, one {# תמונה} two {# תמונות} other {# תמונות}}',
  searching: 'מחפש…',
  clear: 'ניקוי',
} satisfies Record<keyof typeof en, string>
