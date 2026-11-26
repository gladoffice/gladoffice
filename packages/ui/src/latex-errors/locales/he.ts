// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'לא ניתן לקרוא את הנוסחה. יש לבדוק את קוד LaTeX.',
  unknownCommand: 'פקודה לא מוכרת ⁦"{name}"⁩ במיקום {n}.',
  unknownEnvironment: 'סביבה לא מוכרת ⁦"{name}"⁩ במיקום {n}.',
  missingClose: 'חסר תו סוגר עבור ⁦"{name}"⁩ במיקום {n}.',
  unmatchedClose: 'אין תו פותח שתואם ל־⁦"{name}"⁩ במיקום {n}.',
  missingArgument: 'נדרש ארגומנט עבור ⁦"{name}"⁩ במיקום {n}.',
  missingEnd: 'הסביבה ⁦"{name}"⁩ במיקום {n} לא הסתיימה.',
  badDelimiter: 'אי אפשר להשתמש ב־⁦"{name}"⁩ במיקום {n} כתו סוגריים.',
  unexpected: '⁦"{name}"⁩ מופיע במיקום לא צפוי ({n}).',
} satisfies Record<keyof typeof en, string>
