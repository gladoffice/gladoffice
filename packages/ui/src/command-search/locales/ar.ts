// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'البحث عن الأوامر',
  placeholder: 'البحث عن الأوامر',
  results: 'الأوامر',
  noResults: 'لا توجد نتائج',
  resultCount: '{count, plural, one {# result} other {# results}}',
  shortcut: 'الاختصار: {key}',
  contextMenu: 'في قائمة النقر بزر الماوس الأيمن',
  unavailable: 'غير متاح هنا الآن',
  runCommand: 'تنفيذ الأمر',
  quickAccess: 'الوصول السريع',
  saveAsType: 'حفظ بصيغة {format}',
  topBar: 'الشريط العلوي',
} satisfies Record<keyof typeof en, string>
