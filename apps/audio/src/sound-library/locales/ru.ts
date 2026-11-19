// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Библиотека звуковых эффектов',
  categories: 'Категории',
  all: 'Все',
  search: 'Поиск звуков',
  clear: 'Очистить',
  count: '{count, plural, one {# звук} few {# звука} many {# звуков} other {# звука}}',
  empty: 'Подходящих звуков не найдено',
  play: 'Воспроизвести {name}',
  stop: 'Остановить «{name}»',
  category_interface: 'Интерфейс',
  category_transitions: 'Переходы',
  category_nature: 'Природа',
  category_objects: 'Предметы',
  category_people: 'Люди',
  category_music: 'Музыка',
  category_cartoon: 'Мультфильм',
  category_ambience: 'Фоновые звуки',
} satisfies Record<keyof typeof en, string>
