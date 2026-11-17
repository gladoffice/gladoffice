// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  libraryCategories: 'Категории',
  libraryCount:
    '{count, plural, one {# изображение} few {# изображения} many {# изображений} other {# изображения}}',
  librarySearching: 'Поиск…',
  libraryClear: 'Очистить',
} satisfies Record<keyof typeof en, string>
