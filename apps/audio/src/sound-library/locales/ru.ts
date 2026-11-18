// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Категории',
  all: 'Все',
  search: 'Search sounds',
  clear: 'Очистить',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Воспроизвести {name}',
  stop: 'Остановить «{name}»',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Природа',
  category_objects: 'Предметы',
  category_people: 'Люди',
  category_music: 'Музыка',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
