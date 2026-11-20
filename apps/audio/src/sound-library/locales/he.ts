// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'ספריית אפקטים קוליים',
  categories: 'קטגוריות',
  all: 'הכול',
  search: 'חיפוש צלילים',
  clear: 'ניקוי',
  count: '{count, plural, one {צליל אחד} two {שני צלילים} other {# צלילים}}',
  empty: 'אין צלילים תואמים',
  play: 'השמעת {name}',
  stop: 'עצירת {name}',
  category_interface: 'ממשק',
  category_transitions: 'מעברים',
  category_nature: 'טבע',
  category_objects: 'חפצים',
  category_people: 'אנשים',
  category_music: 'מוזיקה',
  category_cartoon: 'קריקטורה',
  category_ambience: 'צלילי סביבה',
} satisfies Record<keyof typeof en, string>
