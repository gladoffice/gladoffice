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
  noteValues: 'Note values',
  noteValuesDouble: 'Double',
  noteValuesHalve: 'Halve',
  noteValuesTooShort:
    'Some notes are already as short as they can be written (64ths), so the note values cannot be halved.',
  noteValuesTuplet: 'A tuplet would cross a bar line. Change the tuplet first.',
  noteValuesRefused: 'The note values cannot be changed here.',
} satisfies Record<keyof typeof en, string>
