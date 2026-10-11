// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'مساعد الذكاء الاصطناعي',
  close: 'إغلاق لوحة الذكاء الاصطناعي',
  conversation: 'المحادثة',
  you: 'أنت',
  assistant: 'المساعد',
  empty: 'اطرح سؤالًا أو صِف تغييرًا في هذا المستند.',
  prompt: 'رسالتك',
  placeholder: 'ماذا تريد أن تفعل؟',
  send: 'إرسال',
  stop: 'إيقاف',
  preparing: 'جارٍ إعداد طلبك…',
  running: 'جارٍ العمل…',
  stopping: 'جارٍ الإيقاف والتحقق من التغييرات المكتملة…',
  indeterminate: 'حالة التغييرات غير مؤكدة. تحقّق منها قبل المتابعة.',
  disposed: 'أُغلقت جلسة هذا المستند.',
  reconcile: 'التحقق من حالة التغييرات',
  attach: 'إرفاق ملفات',
  attaching: 'جارٍ إعداد المرفقات…',
  attachments: 'المرفقات',
  removeAttachment: 'إزالة {name}',
  selection: 'السياق المحدد',
  clearSelection: 'مسح السياق المحدد',
  queue: 'قائمة انتظار التحديدات',
  useSelection: 'استخدام {name}',
  removeSelection: 'إزالة التحديد {name} من قائمة الانتظار',
  presets: 'طلبات مقترحة',
  restorePrompt: 'استخدام آخر طلب',
  changes: 'التغييرات',
  changeCount: 'التغييرات: {count}',
  undoTool: 'التراجع عن التغيير',
  undoRun: 'التراجع عن التنفيذ',
  undoPending: 'جارٍ التراجع…',
  undone: 'تم التراجع',
  undoConflict: 'تتداخل هذه التغييرات مع أعمال لاحقة. لم يتم التراجع عن أي شيء.',
  undoExpired: 'لم يعد التراجع عن هذه التغييرات متاحًا.',
  undoIndeterminate: 'حالة التراجع غير مؤكدة. تحقّق منها قبل المتابعة.',
  undoTailOnly: 'لا يمكن التراجع إلا ما دامت هذه التغييرات هي أحدث التعديلات.',
  requestFailed: 'تعذّر إكمال الطلب. تم الاحتفاظ بمسودتك غير المرسلة.',
  attachmentFailed: 'تعذّر إعداد المرفقات.',
  actionFailed: 'تعذّر إكمال الإجراء.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'اضبط مزوّدًا في الإعدادات لإرسال طلب جديد.',
  tools: 'نشاط الأدوات',
  toolRunning: 'جارٍ تشغيل {name}…',
  toolFailed: 'فشلت الأداة',
  keyboardHint: 'Enter للإرسال · Shift+Enter لسطر جديد · Esc للإيقاف',
  noSaveNote: 'لا تُحفظ تغييرات الذكاء الاصطناعي تلقائيًا.',
  copyReply: 'نسخ الرد',
  copied: 'تم النسخ',
  continue: 'متابعة',
  incomplete: 'توقفت الإجابة قبل اكتمالها.',
  trackRevisions: 'تعقب تعديلات الذكاء الاصطناعي كتغييرات',
} satisfies AgentPanelStrings
