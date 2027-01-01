// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'عناصر الأرشيف',
  filter: 'تصفية',
  extract: 'استخراج',
  extractAll: 'استخراج الكل',
  name: 'الاسم',
  size: 'الحجم',
  packed: 'المضغوط',
  modified: 'تاريخ التعديل',
  empty: 'هذا الأرشيف فارغ.',
  noMatch: 'لا توجد عناصر مطابقة.',
  tooLarge: 'أكبر من أن يُفك ضغطه',
  unpacking: 'جارٍ فك ضغط {name}…',
  extracting: 'جارٍ استخراج {done} من {total}…',
  extracted:
    '{count, plural, zero {لم يُستخرج أي ملف.} one {تم استخراج ملف واحد.} two {تم استخراج ملفين.} few {تم استخراج # ملفات.} many {تم استخراج # ملفًا.} other {تم استخراج # ملف.}}',
  encrypted: 'هذا الأرشيف مشفّر ولا يمكن فتحه.',
  rar: 'أرشيفات RAR غير مدعومة.',
  unknown: 'هذا الملف ليس أرشيفًا يستطيع GladOffice قراءته.',
  corrupt: 'الأرشيف تالف ولا يمكن قراءته.',
  method: 'هذا العنصر مضغوط بطريقة لا يستطيع GladOffice فك ضغطها.',
  tooLargeEntry: 'هذا العنصر أكبر من أن يُفك ضغطه.',
  tooLargeArchive: 'هذا الأرشيف أكبر من أن يُفتح.',
  skipped:
    '{count, plural, zero {لم يتعذّر فك ضغط أي عنصر:} one {تعذّر فك ضغط عنصر واحد وتم تخطّيه:} two {تعذّر فك ضغط عنصرين وتم تخطّيهما:} few {تعذّر فك ضغط # عناصر وتم تخطّيها:} many {تعذّر فك ضغط # عنصرًا وتم تخطّيها:} other {تعذّر فك ضغط # عنصر وتم تخطّيها:}} {names}',
} satisfies Record<keyof typeof en, string>
