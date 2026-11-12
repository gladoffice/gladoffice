// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'صفحات المستند',
  pageLabel: 'الصفحة {page}',
  previousPage: 'الصفحة السابقة',
  nextPage: 'الصفحة التالية',
  pageNumber: 'رقم الصفحة',
  pageCount: '/ {count}',
  zoomOut: 'تصغير',
  zoomIn: 'تكبير',
  fitWidth: 'ملاءمة العرض',
  pageFailed: 'تعذّر رسم هذه الصفحة',
  notPaged: 'هذا الملف ليس مستند DjVu أو XPS يمكن قراءته',
  djvuIndirect: 'يحتفظ ملف DjVu هذا بصفحاته في ملفات أخرى',
  xpsProtected: 'مستند XPS هذا محمي ولا يمكن فتحه',
  pdfNoText: 'يحتوي ملف PDF على صور للصفحات؛ ولا يمكن تحديد نصه',
} satisfies Record<keyof typeof en, string>
