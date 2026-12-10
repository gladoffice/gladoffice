// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  video: 'וידאו',
  play: 'הפעלה',
  pause: 'השהיה',
  frameBack: 'הפריים הקודם',
  frameForward: 'הפריים הבא',
  position: 'מיקום',
  speed: 'מהירות',
  volume: 'עוצמת קול',
  mute: 'השתקה',
  unmute: 'ביטול השתקה',
  fullScreen: 'מסך מלא',
  exitFullScreen: 'יציאה ממסך מלא',
  markStart: 'קביעת התחלה',
  markEnd: 'קביעת סיום',
  clearPart: 'ניקוי הקטע',
  part: 'קטע {start} – {end}',
  saveFrame: 'שמירת הפריים כ-PNG',
  editFrame: 'עריכת הפריים בעורך התמונות',
  cannotPlay: 'לא ניתן להפעיל את הסרטון הזה בדפדפן זה',
  damaged: 'נראה שהקובץ פגום או שאינו קובץ וידאו',
  noPicture: 'הדפדפן לא יכול להציג את התמונה בסרטון הזה, אבל השמע ממשיך להתנגן',
  noPictureSilent: 'הדפדפן לא יכול להציג את התמונה בסרטון הזה',
  saveFailed: 'לא ניתן היה לשמור את הסרטון בפורמט זה',
  noSound: 'דפדפן זה אינו יכול לקודד את האודיו עבור {format}: לסרטון השמור אין אודיו',
  scaledDown: 'דפדפן זה אינו יכול לקודד {format} בגודל סרטון זה: הוא נשמר בגודל {width} × {height}',
  // English until translated
  opusSound:
    'השמע נשמר ב-Opus כי דפדפן זה אינו יכול לקודד AAC. ייתכן שחלק מהנגנים והיישומים לא ישמיעו אותו',
  installAdvice:
    'כדי להוסיף תמיכה ב-MP4 (H.264 ו-AAC), הריצו את {command} במסוף ואז הפעילו מחדש את GladOffice.',
  installAdviceGeneric:
    'כדי להוסיף תמיכה ב-MP4 (H.264 ו-AAC), התקינו את תוספי GStreamer מקבוצת “Bad” של ההפצה שלכם ואז הפעילו מחדש את GladOffice.',
} satisfies Record<keyof typeof en, string>
