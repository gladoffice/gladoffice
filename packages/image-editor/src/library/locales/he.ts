// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'קטגוריות',
  libraryCount: '{count, plural, one {# תמונה} two {# תמונות} other {# תמונות}}',
  librarySearching: 'מחפש…',
  libraryClear: 'ניקוי',
} satisfies Record<keyof typeof en, string>
