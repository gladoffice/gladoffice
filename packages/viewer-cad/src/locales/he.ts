// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'שרטוט',
  fit: 'התאמה',
  zoomIn: 'הגדלה',
  zoomOut: 'הקטנה',
  layers: 'שכבות',
  lightGround: 'רקע בהיר',
  darkGround: 'רקע כהה',
  errorTooLarge: 'השרטוט הזה גדול מדי להצגה',
  errorUnreadable: 'הקובץ הזה אינו שרטוט DXF ש-GladOffice יכול לקרוא',
  saveFailed: 'לא ניתן היה לשמור את השרטוט הזה בפורמט הזה',
  pdfTextLeftOut: 'חלק מהטקסט משתמש בתווים שגופן ה-PDF אינו יכול לכתוב, והוא הושמט',
} satisfies Record<keyof typeof en, string>
