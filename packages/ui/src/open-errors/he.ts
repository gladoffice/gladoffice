// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  needsPassword: 'הקובץ הזה מוגן בסיסמה. שמרו אותו קודם ב-Office בלי הסיסמה, ואז פתחו אותו כאן.',
  converterOffline:
    'הפורמט הזה דורש את ממיר המסמכים, שעדיין לא נמצא במכשיר הזה. התחברו לאינטרנט פעם אחת כדי להוריד אותו, ואז נסו שוב.',
  encryptionUnsupported:
    'הקובץ הזה משתמש בהצפנה ש-GladOffice לא יכול לפתוח. שמרו אותו קודם ב-Office בלי סיסמה.',
  encryptedDamaged: 'הקובץ הזה, המוגן בסיסמה, פגום.',
  savedWithoutPassword:
    'קובץ ה-{format} נשמר בלי סיסמה: רק קובצי Word, Excel ו-PowerPoint יכולים לשמור על סיסמה.',
  textInPdfPicture: 'חיפוש והעתקה לא ימצאו את הטקסט הזה ב-PDF, כי הוא חלק מתמונת העמוד: {texts}',
} satisfies Record<keyof typeof en, string>
