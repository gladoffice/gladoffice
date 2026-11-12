// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'עמודי המסמך',
  pageLabel: 'עמוד {page}',
  previousPage: 'העמוד הקודם',
  nextPage: 'העמוד הבא',
  pageNumber: 'מספר עמוד',
  pageCount: '/ {count}',
  zoomOut: 'הקטנה',
  zoomIn: 'הגדלה',
  fitWidth: 'התאמה לרוחב',
  pageFailed: 'לא ניתן היה לצייר את העמוד הזה',
  notPaged: 'הקובץ הזה אינו מסמך DjVu או XPS שניתן לקרוא',
  djvuIndirect: 'קובץ DjVu זה שומר את העמודים שלו בקבצים אחרים',
  xpsProtected: 'מסמך XPS זה מוגן ולא ניתן לפתוח אותו',
  pdfNoText: 'קובץ ה-PDF מכיל תמונות של העמודים; לא ניתן לבחור את הטקסט שבו',
} satisfies Record<keyof typeof en, string>
