// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/he.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'בדיקת AI',
    prompt:
      'בדוק את הגיליון הזה לאיתור בעיות: 1) שגיאות נוסחה (#REF!,‏ #DIV/0! וכו׳), טווחים שאינם מכסים את כל הנתונים, עמודות חסרות בשורות סיכום; 2) מספרים וטקסט מעורבבים באותה עמודה, פורמטים לא אחידים של תאריכים, חריגים בולטים ושורות כפולות; 3) סיכומים שאינם תואמים את הפירוט, עמודות אחוזים שאינן מסתכמות ל-100%. פרט את הבעיות שנמצאו והצע תיקונים',
  },
  'sheets.analyze': {
    label: 'ניתוח AI',
    prompt: 'נתח את הנתונים בגיליון זה וסכם ממצאים עיקריים, מגמות וחריגות',
  },
  'sheets.translate': {
    label: 'תרגם',
    prompt: 'תרגם את הטקסט בטווח הנבחר ל{language} וכתוב את התרגומים חזרה לאותם תאים.',
  },
} satisfies AgentPanelSheetsPresetStrings
