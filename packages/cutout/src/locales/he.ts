// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'הסר רקע',
  method: 'שיטה',
  oneClick: 'הסרה בלחיצה אחת',
  byColor: 'לפי צבע',
  original: 'מקור',
  result: 'תוצאה',
  firstUse: 'הורדה חד־פעמית של כ־{size}',
  downloading: 'מתבצעת הורדה… {percent}%',
  finding: 'מזהה את האובייקט המרכזי…',
  failed: 'האפשרות ״הסרה בלחיצה אחת״ אינה פועלת במכשיר זה. נסה את ״לפי צבע״.',
  cannotChange: 'לא ניתן לשנות תמונה זו כאן.',
  colorToRemove: 'צבע להסרה',
  clickColor: 'לחץ על הצבע להסרה',
  tolerance: 'סבילות',
  fromEdges: 'רק היכן שהוא נוגע בקצוות',
  apply: 'החל',
  cancel: 'ביטול',
  close: 'סגירה',
} satisfies Record<keyof typeof en, string>
