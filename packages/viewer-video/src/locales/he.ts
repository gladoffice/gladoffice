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
  saveFailed: 'לא ניתן היה לשמור את הסרטון בפורמט זה',
  noSound: 'This browser cannot encode the sound for {format}: the saved video has no sound',
  scaledDown:
    'This browser cannot encode {format} at this video size: it was saved at {width} × {height}',
} satisfies Record<keyof typeof en, string>
