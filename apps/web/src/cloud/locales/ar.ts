// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  cloudGoOnAsk: 'يُفتح Google Drive في نافذة مستقلة.',
  cloudGoOn: 'متابعة',
  cloudWaiting: 'تابع في نافذة Google. ستُغلق تلقائيًا عند الانتهاء.',
  cloudWaitingBrowser: 'Go on in your browser. When you are done there, come back here.',
  cloudOpenAgain: 'إعادة فتح النافذة',
  cloudWindowDone: 'تم. يمكنك إغلاق هذه النافذة.',
  cloudSaveWhere: 'أين تريد حفظه في Google Drive؟',
  cloudMyDrive: 'ملفاتي',
  cloudChooseFolder: 'اختيار مجلد…',
  cloudChanged:
    'تغيّر {name} في Google Drive منذ فتحه هنا. هل تريد استبداله بإصدارك أم حفظ إصدارك كنسخة؟',
  cloudSaveCopy: 'حفظ كنسخة',
  cloudKept: 'تغييراتك محفوظة على هذا الجهاز.',
  cloudError_offline: 'تعذّر الوصول إلى Google Drive. تحقق من الاتصال.',
  'cloudError_signed-out': 'لم يقبل Google Drive تسجيل الدخول.',
  cloudError_gone:
    'لم يعد الملف موجودًا في Google Drive، أو لا يمكن فتحه باستخدام حساب Google هذا.',
  cloudError_denied: 'لا يسمح Google Drive بهذا الإجراء على الملف أو المجلد.',
  cloudError_busy: 'خدمة Google Drive مشغولة. حاول مجددًا بعد بضع دقائق.',
  cloudError_full: 'نفدت مساحة التخزين في Google Drive.',
  'cloudError_google-format':
    'هذا مستند Google. نزّله من Google Drive بصيغة Office، ثم افتح الملف الذي نزّلته.',
  'cloudError_too-large':
    'لا يمكن حفظ ملفات يزيد حجمها على 5 MB في Google Drive باستخدام هذا المتصفح.',
  cloudError_unconfirmed: 'لم يؤكد Google Drive استلام الملف بالكامل.',
  cloudError_failed: 'أبلغ Google Drive عن خطأ.',
} satisfies Record<keyof typeof en, string>
