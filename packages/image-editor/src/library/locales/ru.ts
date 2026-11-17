// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  categories: 'Категории',
  count:
    '{count, plural, one {# изображение} few {# изображения} many {# изображений} other {# изображения}}',
  searching: 'Поиск…',
  clear: 'Очистить',
} satisfies Record<keyof typeof en, string>
