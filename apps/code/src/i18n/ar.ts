// SPDX-License-Identifier: Apache-2.0
import type { CodeStrings } from '../strings'

export default {
  wrap: 'التفاف الأسطر',
  preview: 'معاينة',
  find: 'بحث',
  syntax: 'بناء الجملة',
  plainText: 'نص عادي',
  position: 'سطر {line}، عمود {col}',
  print: 'طباعة…',
  exportWord: 'تصدير بصيغة Word…',
  checkSpelling: 'التدقيق الإملائي',
  outline: 'المخطط التفصيلي',
  noHeadings: 'لا توجد عناوين بعد',
  diagram: 'مخطط',
  previewOf: 'معاينة {name}',
  remoteNotLoaded: 'لا يتم تحميل محتوى من مواقع أخرى في هذه المعاينة.',
  editorLabel: 'نص {name}',
  notText: '«{name}» ليس ملفًا نصيًا بترميز UTF-8 أو UTF-16، لذا لا يمكن تحريره هنا.',
  copyErrorDetails: 'Copy error details',
  previewTooLarge: 'This file is too large to preview (the limit is {limit} MB).',
  previewTooComplex:
    'This file is too complex to preview: it nests too deeply or takes too long to read.',
} satisfies CodeStrings
