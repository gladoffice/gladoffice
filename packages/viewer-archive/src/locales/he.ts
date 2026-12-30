// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'פריטי הארכיון',
  filter: 'סינון',
  extract: 'חילוץ',
  extractAll: 'חילוץ הכול',
  name: 'שם',
  size: 'גודל',
  packed: 'דחוס',
  modified: 'שונה',
  empty: 'הארכיון ריק.',
  noMatch: 'אין פריטים תואמים.',
  tooLarge: 'גדול מדי לחילוץ',
  unpacking: 'Unpacking {name}…',
  extracting: 'מחלץ {done} מתוך {total}…',
  extracted: '{count, plural, one {חולץ קובץ אחד.} two {חולצו שני קבצים.} other {חולצו # קבצים.}}',
  encrypted: 'הארכיון מוצפן ולא ניתן לפתוח אותו.',
  rar: 'ארכיוני RAR אינם נתמכים.',
  unknown: 'קובץ זה אינו ארכיון ש-GladOffice יכול לקרוא.',
  corrupt: 'הארכיון פגום ולא ניתן לקרוא אותו.',
  method: 'הפריט דחוס בשיטה ש-GladOffice לא יכול לחלץ.',
  tooLargeEntry: 'הפריט גדול מדי לחילוץ.',
  tooLargeArchive: 'הארכיון גדול מדי לפתיחה.',
  skipped:
    '{count, plural, one {לא ניתן היה לחלץ פריט אחד והוא דולג:} two {לא ניתן היה לחלץ שני פריטים והם דולגו:} other {לא ניתן היה לחלץ # פריטים והם דולגו:}} {names}',
} satisfies Record<keyof typeof en, string>
