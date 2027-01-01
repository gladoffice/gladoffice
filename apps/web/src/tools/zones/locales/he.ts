// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'תאריך',
  chooseDate: 'בחירת תאריך',
  previousMonth: 'החודש הקודם',
  nextMonth: 'החודש הבא',
  time: 'השעה ב־{city}',
  now: 'עכשיו',
  copy: 'העתקת השעות בכל הערים ברגע הזה',
  add: 'הוספת עיר, מדינה או אזור',
  nothingFound: 'לא נמצאה עיר. כדאי לנסות עיר גדולה יותר בסביבה, או את שם המדינה או האזור.',
  yourTime: 'הזמן המקומי שלך',
  remove: 'הסרת {city}',
  workingHours: 'שעות העבודה, מ־{from} עד {to}',
  everyone: 'שעות עבודה משותפות',
  nobody: 'אין שעה שבה כל הערים נמצאות בשעות העבודה.',
  forward: 'ב־{date} מזיזים את השעון {time} קדימה',
  back: 'ב־{date} מזיזים את השעון {time} אחורה',
} satisfies Record<keyof typeof en, string>
