// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Страницы документа',
  pageLabel: 'Страница {page}',
  previousPage: 'Предыдущая страница',
  nextPage: 'Следующая страница',
  pageNumber: 'Номер страницы',
  pageCount: '/ {count}',
  zoomOut: 'Уменьшить',
  zoomIn: 'Увеличить',
  fitWidth: 'Вписать по ширине',
  pageFailed: 'Не удалось отрисовать эту страницу',
  notPaged: 'Этот файл не является документом DjVu или XPS, который можно прочитать',
  djvuIndirect: 'Этот файл DjVu хранит свои страницы в других файлах',
  xpsProtected: 'Этот документ XPS защищён, его нельзя открыть',
  pdfNoText: 'PDF содержит изображения страниц; его текст нельзя выделить',
} satisfies Record<keyof typeof en, string>
