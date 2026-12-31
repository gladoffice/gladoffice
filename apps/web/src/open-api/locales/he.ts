// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle: 'הדף הזה פותח קבצים שאתרים אחרים שולחים אל GladOffice. כרגע אף אתר לא שולח קובץ.',
  openHome: 'מעבר אל GladOffice',
  openWaiting: 'בהמתנה לקובץ מ-{site}…',
  openAsk: '{site} מבקש לפתוח את {name} ב-GladOffice',
  openAskMore: 'הקובץ נפתח במכשיר הזה. כששומרים אותו ב-GladOffice, הקובץ הערוך חוזר אל {site}.',
  openOpen: 'פתיחה',
  openCancel: 'ביטול',
  openDone: 'הסתיים. אפשר לסגור את הכרטיסייה הזו.',
  openKeep: 'השאירו את הכרטיסייה הזו פתוחה בזמן העריכה',
  openKeepMore:
    '{name} נפתח בכרטיסייה חדשה. כששומרים אותו שם, הוא חוזר אל {site} דרך הכרטיסייה הזו.',
  openAgain: 'פתיחה שוב',
  openDownloadAsk: 'להוריד את {name} מ-{site} ולפתוח אותו ב-GladOffice?',
  openDownloadMore: '{site} יראה שהורדת את הקובץ. העריכות שלך לא יחזרו אליו.',
  openDownload: 'הורדה',
  openLoading: 'מוריד את {name} מ-{site}…',
  openReady: '{name} הורד',
  openKeepHere: '{name} נפתח בכרטיסייה חדשה. אפשר לסגור את זו.',
  openFailed:
    'לא ניתן להוריד את {name}. ייתכן שהוא כבר לא קיים, או ש-{site} לא מאפשר לאתרים אחרים לקרוא אותו.',
  openTryAgain: 'ניסיון חוזר',
  sentGone: 'הקובץ כבר לא נמצא שם. פתחו אותו שוב מהאתר.',
  sentSavesBack: 'שמירת {name} שולחת אותו בחזרה אל {site}.',
  send_closed:
    'הכרטיסייה שמקשרת את הקובץ הזה אל {site} סגורה, ולכן אי אפשר לשלוח אותו בחזרה. השינויים שלך נשמרים במכשיר הזה.',
  send_refused: '{site} לא קיבל את הקובץ. השינויים שלך נשמרים במכשיר הזה.',
  send_silent: '{site} לא אישר שהקובץ אצלו. השינויים שלך נשמרים במכשיר הזה.',
} satisfies Record<keyof typeof en, string>
