// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'מחברים',
  authorName: 'שם',
  authorRole: 'תפקיד',
  addAuthor: 'הוספת מחבר',
  removeAuthor: 'הסרה',
  description: 'תיאור',
  language: 'שפה',
  languageError: 'יש להזין תגי שפה כגון en או zh-Hans, מופרדים בפסיקים.',
  limitError: 'אפשר להזין עד 100 פריטים, באורך של עד 4,096 תווים כל אחד.',
  license: 'רישיון',
  licenseError: 'יש להשתמש בביטוי רישיון SPDX, כגון CC-BY-4.0 או MIT OR Apache-2.0.',
  licenseText: 'נוסח הרישיון',
  source: 'מקור',
  roleAuthor: 'מחבר',
  roleComposer: 'מלחין',
  roleLyricist: 'תמלילן',
  roleArranger: 'מעבד',
  roleArtist: 'אמן',
  roleEditor: 'עורך',
  roleTranslator: 'מתרגם',
  roleIllustrator: 'מאייר',
} satisfies Record<keyof typeof en, string>
