// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'קטגוריות',
  all: 'הכול',
  search: 'Search sounds',
  clear: 'ניקוי',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'השמעת {name}',
  stop: 'עצירת {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'טבע',
  category_objects: 'חפצים',
  category_people: 'אנשים',
  category_music: 'מוזיקה',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
