// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  fitWidthUpTo100: 'התאמה לרוחב (עד 100%)',
  regions: 'מעבר בין הסרגל העליון לעורך',
  // Record melody (docs/spec/music/hum.md)
  humTitle: 'הקלטת מנגינה',
  humCountIn: 'התחילו לשיר אחרי הספירה: {beats}',
  humRecording: 'ההקלטה החלה. שירו או זמזמו קו מלודי אחד.',
  humLevel: 'עוצמת הקלט',
  humStop: 'עצירה',
  humAnalysing: 'מאזין למנגינה…',
  humSummary: '{notes} תווים ב-{bars} תיבות, בשירה בסולם {key}',
  humPreview: 'התווים שנשמעו, תיבה אחר תיבה',
  humGrid: 'רשת',
  humEighths: 'שמיניות',
  humSixteenths: 'חלקי שש־עשרה',
  humOctave: 'אוקטבה',
  humOctaveDown: 'אוקטבה למטה',
  humOctaveUp: 'אוקטבה למעלה',
  humAsSung: 'לפי הביצוע המקורי',
  humAsSungTooltip: 'כתיבת התווים כפי שהושרו, בלי להתאים אותם לצלילי הסולם',
  humToKey: 'טרנספוזיציה לסולם הפרטיטורה ({key})',
  humInsert: 'הוספה',
  humAgain: 'הקלטה מחדש',
  humDenied: 'הגישה למיקרופון נדחתה. אפשרו את השימוש בו בהגדרות האתר בדפדפן ונסו שוב.',
  humNoMicrophone: 'לא נמצא מיקרופון. חברו מיקרופון ונסו שוב.',
  humUnsupported: 'דפדפן זה אינו יכול להקליט ממיקרופון.',
  humNothing: 'לא נשמעה מנגינה. שירו או זמזמו מעט חזק יותר, צליל אחד בכל פעם.',
  humFailed: 'לא ניתן להקליט את המנגינה: {reason}',
  noteValues: 'ערכי תווים',
  noteValuesDouble: 'הכפלה פי שניים',
  noteValuesHalve: 'חלוקה לשניים',
  noteValuesTooShort:
    'חלק מהתווים כבר כתובים בערך הקצר ביותר האפשרי (תווים של 1/64), ולכן אי אפשר לחלק את ערכי התווים לשניים.',
  noteValuesTuplet: 'חלוקה לא סדירה תחצה קו תיבה. יש לשנות אותה תחילה.',
  noteValuesRefused: 'אי אפשר לשנות כאן את ערכי התווים.',
} satisfies Record<keyof typeof en, string>
