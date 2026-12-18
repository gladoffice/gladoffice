// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'חיפוש פקודות',
  placeholder: 'חיפוש פקודות',
  results: 'פקודות',
  noResults: 'אין תוצאות',
  resultCount: '{count, plural, one {# תוצאה} two {# תוצאות} other {# תוצאות}}',
  shortcut: 'קיצור מקשים: {key}',
  contextMenu: 'בתפריט הלחיצה הימנית',
  unavailable: 'לא זמין כאן כרגע',
  runCommand: 'הפעלת פקודה',
  quickAccess: 'גישה מהירה',
  saveAsType: 'שמירה כ-{format}',
  topBar: 'סרגל עליון',
} satisfies Record<keyof typeof en, string>
