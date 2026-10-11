// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'עוזר AI',
  close: 'סגירת חלונית AI',
  conversation: 'שיחה',
  you: 'את/ה',
  assistant: 'עוזר',
  empty: 'אפשר לשאול שאלה או לתאר שינוי במסמך הזה.',
  prompt: 'ההודעה שלך',
  placeholder: 'מה ברצונך לעשות?',
  send: 'שליחה',
  stop: 'עצירה',
  preparing: 'הבקשה שלך בהכנה…',
  running: 'העבודה מתבצעת…',
  stopping: 'מתבצעת עצירה ובדיקה של השינויים שהושלמו…',
  indeterminate: 'מצב השינויים אינו ברור. יש לבדוק אותו לפני שממשיכים.',
  disposed: 'ההפעלה של המסמך הזה נסגרה.',
  reconcile: 'בדיקת מצב השינויים',
  attach: 'צירוף קבצים',
  attaching: 'הקבצים המצורפים בהכנה…',
  attachments: 'קבצים מצורפים',
  removeAttachment: 'הסרת {name}',
  selection: 'ההקשר שנבחר',
  clearSelection: 'ניקוי ההקשר שנבחר',
  queue: 'תור הבחירות',
  useSelection: 'שימוש ב-{name}',
  removeSelection: 'הסרת הבחירה {name} מהתור',
  presets: 'הנחיות מוצעות',
  restorePrompt: 'שימוש בהנחיה האחרונה',
  changes: 'שינויים',
  changeCount: 'שינויים: {count}',
  undoTool: 'ביטול השינוי',
  undoRun: 'ביטול השינויים מההרצה',
  undoPending: 'ביטול השינויים מתבצע…',
  undone: 'בוטל',
  undoConflict: 'השינויים האלה חופפים לעבודה מאוחרת יותר. שום דבר לא בוטל.',
  undoExpired: 'אי אפשר עוד לבטל את השינויים האלה.',
  undoIndeterminate: 'מצב הביטול אינו ברור. יש לבדוק אותו לפני שממשיכים.',
  undoTailOnly: 'אפשר לבטל רק כל עוד אלה השינויים האחרונים.',
  requestFailed: 'לא ניתן היה להשלים את הבקשה. הטיוטה שלא נשלחה נשמרה.',
  attachmentFailed: 'לא ניתן היה להכין את הקבצים המצורפים.',
  actionFailed: 'לא ניתן היה להשלים את הפעולה.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'יש להגדיר ספק בהגדרות כדי לשלוח בקשה חדשה.',
  tools: 'פעילות כלים',
  toolRunning: 'הרצת {name}…',
  toolFailed: 'הכלי נכשל',
  keyboardHint: 'Enter לשליחה · Shift+Enter לשורה חדשה · Esc לעצירה',
  noSaveNote: 'שינויי AI אינם נשמרים אוטומטית.',
  copyReply: 'העתקת התשובה',
  copied: 'הועתק',
  continue: 'המשך',
  incomplete: 'התשובה נעצרה לפני שהסתיימה.',
  trackRevisions: 'מעקב אחר עריכות AI כשינויים',
} satisfies AgentPanelStrings
