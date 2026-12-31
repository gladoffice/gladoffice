// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'Google Drive נפתח בחלון נפרד.',
  cloudGoOn: 'המשך',
  cloudWaiting: 'המשיכו בחלון של Google. החלון ייסגר מעצמו בסיום.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'פתח שוב את החלון',
  cloudWindowDone: 'הפעולה הושלמה. אפשר לסגור את החלון.',
  cloudSaveWhere: 'איפה לשמור ב-Google Drive?',
  cloudMyDrive: 'האחסון שלי',
  cloudChooseFolder: 'בחר תיקייה…',
  cloudChanged:
    'הקובץ {name} השתנה ב-Google Drive מאז שנפתח כאן. להחליף אותו בגרסה שלך או לשמור את הגרסה שלך כעותק?',
  cloudSaveCopy: 'שמור כעותק',
  cloudKept: 'השינויים נשמרים במכשיר הזה.',
  cloudError_offline: 'לא ניתן להתחבר ל-Google Drive. בדקו את החיבור.',
  'cloudError_signed-out': 'Google Drive דחה את הכניסה לחשבון.',
  cloudError_gone: 'הקובץ כבר לא נמצא ב-Google Drive, או שאין לחשבון Google הזה הרשאה לפתוח אותו.',
  cloudError_denied: 'Google Drive אינו מאפשר לבצע את הפעולה בקובץ או בתיקייה.',
  cloudError_busy: 'Google Drive עמוס. נסו שוב בעוד כמה דקות.',
  cloudError_full: 'אין עוד מקום פנוי ב-Google Drive הזה.',
  'cloudError_google-format':
    'זהו מסמך של Google. הורידו אותו מ-Google Drive כקובץ Office ואז פתחו את הקובץ שהורדתם.',
  'cloudError_too-large': 'בדפדפן הזה לא ניתן לשמור ב-Google Drive קבצים שגודלם מעל 5 MB.',
  cloudError_unconfirmed: 'Google Drive לא אישר שהקובץ התקבל במלואו.',
  cloudError_failed: 'Google Drive החזיר שגיאה.',
} satisfies Record<keyof typeof en, string>
