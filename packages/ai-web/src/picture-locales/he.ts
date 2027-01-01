// SPDX-License-Identifier: Apache-2.0
import type { PictureStrings } from './en'

export default {
  title: 'יצירת תמונה',
  fillTitle: 'מילוי גנרטיבי',
  prompt: 'תיאור התמונה',
  fillPrompt: 'תארו מה להוסיף באזור הנבחר',
  shape: 'צורה',
  fromFrame: 'צורת המסגרת',
  landscape: 'לרוחב',
  square: 'ריבוע',
  portrait: 'לאורך',
  model: 'מזהה מודל',
  cost: '״יצירה״ שולחת את התיאור אל {provider}, ספק ה-AI שלך, שמחייב אותך על התמונה.',
  fillCost:
    '״יצירה״ שולחת את התיאור ואת חלק התמונה שסביב הבחירה אל {provider}, ספק ה-AI שלך, שמחייב אותך על התמונה.',
  generate: 'יצירה',
  cancel: 'ביטול',
  close: 'סגירה',
  started: 'Generating the picture…',
  working: 'יוצר את התמונה… {seconds} שנ׳. {provider} עשוי לחייב אותך גם אם תבטלו.',
  refused: '{provider} דחה את התיאור הזה לפי כללי התוכן שלו. שנו אותו ונסו שוב.',
  noPicture: '{provider} לא שלח תמונה. ייתכן שדחה את התיאור: שנו אותו ונסו שוב.',
  changed: 'הגדרות ה-AI השתנו, ולכן לא נשלח דבר. סגרו את החלון הזה ונסו שוב.',
  change: 'שינוי התמונה הקיימת',
  changePrompt: 'תארו מה לשנות',
  changeCost:
    '״יצירה״ שולחת את התיאור ואת התמונה הקיימת, כפי שנחתכה אך ללא המסננים והצורה שלה, אל {provider}, ספק ה-AI שלך, שמחייב אותך על התמונה.',
  count: 'תמונות לבחירה',
  each: '{provider} מחייב אותך על כל תמונה.',
  choose: 'בחרו את התמונה לשימוש. האחרות לא נשמרות, ו״ביטול״ מוחק את כולן.',
  option: 'תמונה {number}',
  unreadable: 'לא ניתן לקרוא את התמונה הזו, ולכן לא נשלח דבר.',
} satisfies PictureStrings
