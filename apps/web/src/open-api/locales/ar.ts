// SPDX-License-Identifier: Apache-2.0
// English until translated.
import type { en } from './en'

export default {
  openIdle:
    'تفتح هذه الصفحة الملفات التي ترسلها مواقع ويب أخرى إلى GladOffice. لا يرسل أي موقع ملفًا الآن.',
  openHome: 'الانتقال إلى GladOffice',
  openWaiting: 'في انتظار الملف من {site}…',
  openAsk: 'يريد {site} فتح {name} في GladOffice',
  openAskMore:
    'يُفتح الملف على هذا الجهاز. وعند حفظه في GladOffice، يعود الملف المعدَّل إلى {site}.',
  openOpen: 'فتح',
  openCancel: 'إلغاء',
  openDone: 'تم. يمكنك إغلاق علامة التبويب هذه.',
  openKeep: 'أبقِ علامة التبويب هذه مفتوحة أثناء التحرير',
  openKeepMore:
    'فُتح {name} في علامة تبويب جديدة. وعند حفظه هناك، يعود إلى {site} عبر علامة التبويب هذه.',
  openAgain: 'فتح مجددًا',
  openDownloadAsk: 'هل تريد تنزيل {name} من {site} وفتحه في GladOffice؟',
  openDownloadMore: 'سيعرف {site} أنك نزّلت الملف. ولن تعود تعديلاتك إليه.',
  openDownload: 'تنزيل',
  openLoading: 'جارٍ تنزيل {name} من {site}…',
  openReady: 'تم تنزيل {name}',
  openKeepHere: 'فُتح {name} في علامة تبويب جديدة. يمكنك إغلاق هذه.',
  openFailed:
    'تعذّر تنزيل {name}. ربما لم يعد موجودًا، أو أن {site} لا يسمح للمواقع الأخرى بقراءته.',
  openTryAgain: 'إعادة المحاولة',
  sentGone: 'لم يعد الملف موجودًا هناك. افتحه من الموقع مجددًا.',
  sentSavesBack: 'يؤدي حفظ {name} إلى إعادته إلى {site}.',
  send_closed:
    'أُغلقت علامة التبويب التي تربط هذا الملف بـ{site}، لذا لا يمكن إعادته إليه. تغييراتك محفوظة على هذا الجهاز.',
  send_refused: 'لم يقبل {site} الملف. تغييراتك محفوظة على هذا الجهاز.',
  send_silent: 'لم يؤكد {site} استلامه الملف. تغييراتك محفوظة على هذا الجهاز.',
} satisfies Record<keyof typeof en, string>
