// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'إزالة الخلفية',
  method: 'الطريقة',
  oneClick: 'إزالة بنقرة واحدة',
  byColor: 'حسب اللون',
  original: 'الأصل',
  result: 'النتيجة',
  firstUse: 'تنزيل نحو {size} لمرة واحدة',
  downloading: 'جارٍ التنزيل… {percent}%',
  finding: 'جارٍ تحديد العنصر الرئيسي…',
  failed: 'لا تعمل «إزالة بنقرة واحدة» على هذا الجهاز. جرّب «حسب اللون».',
  cannotChange: 'لا يمكن تغيير هذه الصورة هنا.',
  colorToRemove: 'اللون المراد إزالته',
  clickColor: 'انقر فوق اللون المراد إزالته',
  tolerance: 'التفاوت',
  fromEdges: 'فقط حيث يلامس الحواف',
  apply: 'تطبيق',
  cancel: 'إلغاء',
  close: 'إغلاق',
} satisfies Record<keyof typeof en, string>
