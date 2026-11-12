// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Strony dokumentu',
  pageLabel: 'Strona {page}',
  previousPage: 'Poprzednia strona',
  nextPage: 'Następna strona',
  pageNumber: 'Numer strony',
  pageCount: '/ {count}',
  zoomOut: 'Pomniejsz',
  zoomIn: 'Powiększ',
  fitWidth: 'Dopasuj do szerokości',
  pageFailed: 'Nie udało się narysować tej strony',
  notPaged: 'Ten plik nie jest dokumentem DjVu ani XPS, który można odczytać',
  djvuIndirect: 'Ten plik DjVu przechowuje swoje strony w innych plikach',
  xpsProtected: 'Ten dokument XPS jest chroniony i nie można go otworzyć',
  pdfNoText: 'Plik PDF zawiera obrazy stron; nie można zaznaczyć jego tekstu',
} satisfies Record<keyof typeof en, string>
