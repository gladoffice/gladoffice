// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const he = {
  aiOpenAssistant: 'פתיחת עוזר ה-AI',
  aiAskBtn: 'שאל את ה-AI',
  aiCheckBtn: 'בדיקת AI',
  aiCheckPrompt:
    'בדוק את הגיליון הזה לאיתור בעיות: 1) שגיאות נוסחה (#REF!,‏ #DIV/0! וכו׳), טווחים שאינם מכסים את כל הנתונים, עמודות חסרות בשורות סיכום; 2) מספרים וטקסט מעורבבים באותה עמודה, פורמטים לא אחידים של תאריכים, חריגים בולטים ושורות כפולות; 3) סיכומים שאינם תואמים את הפירוט, עמודות אחוזים שאינן מסתכמות ל-100%. פרט את הבעיות שנמצאו והצע תיקונים',
  aiAnalyzeBtn: 'ניתוח AI',
  aiAnalyzePrompt: 'נתח את הנתונים בגיליון זה וסכם ממצאים עיקריים, מגמות וחריגות',
  aiComposerPlaceholder: 'בקשו מה-AI לנתח או לשנות את חוברת העבודה הזו…',
  aiSend: 'שליחה',
  aiCancel: 'ביטול',
  aiToolWorkbookContext: 'קריאת פרטי חוברת העבודה',
  aiToolReadRange: 'קריאת טווח',
  aiToolReadRangeOf: 'קריאת הטווח {range}',
  aiToolAggregate: 'סיכום סטטיסטי של טווח',
  aiToolAggregateOf: 'סיכום סטטיסטי של הטווח {range}',
  aiToolLoadGuide: 'טעינת מדריך',
  aiToolLoadGuideOf: 'טעינת המדריכים {names}',
  aiToolReadFormats: 'קריאת עיצובים',
  aiToolReadFormatsOf: 'קריאת עיצובים {range}',
  aiToolSheetFeatures: 'קריאת מצב תכונות הגיליון',
  aiToolReadCells: 'קריאת תאים',
  aiToolReadCellsCount: 'קריאת {count} תאים',
  aiToolPropose: 'בניית תוכנית שינויים',
  aiToolCreateDocument: 'יצירת קובץ חדש',
  aiToolFindCells: 'חיפוש תאים',
  aiToolFindCellsOf: 'נמצא "{query}" ({count} התאמות)',
  aiToolFindErrors: 'הסריקה לאיתור שגיאות נוסחה הסתיימה (נמצאו {count})',
  aiToolSelectRange: 'בחירת טווח',
  aiToolSelectRangeOf: 'נבחר {range}',
  aiToolTracePrecedents: 'מעקב אחר תאים מזינים',
  aiToolTracePrecedentsOf: 'בוצע מעקב אחר התאים המזינים של {address}',
  aiToolTraceDependents: 'מעקב אחר תאים תלויים',
  aiToolTraceDependentsOf: 'בוצע מעקב אחר התאים התלויים ב-{address} ({count})',
} satisfies Record<keyof typeof zh, string>
