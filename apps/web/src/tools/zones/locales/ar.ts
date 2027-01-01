// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  date: 'التاريخ',
  chooseDate: 'اختر تاريخًا',
  previousMonth: 'الشهر السابق',
  nextMonth: 'الشهر التالي',
  time: 'التوقيت في {city}',
  now: 'الآن',
  copy: 'نسخ التوقيت في كل المدن لهذه اللحظة',
  add: 'إضافة مدينة أو بلد أو منطقة',
  nothingFound: 'لم يُعثر على مدينة. جرّب مدينة أكبر قريبة أو اسم البلد أو المنطقة.',
  yourTime: 'توقيتك المحلي',
  remove: 'إزالة {city}',
  workingHours: 'ساعات العمل، من {from} إلى {to}',
  everyone: 'ساعات العمل المشتركة',
  nobody: 'لا تتداخل ساعات العمل في جميع المدن.',
  forward: 'تقديم الساعة في {date}: {time}',
  back: 'تأخير الساعة في {date}: {time}',
} satisfies Record<keyof typeof en, string>
