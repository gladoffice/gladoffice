// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Strany dokumentu',
  pageLabel: 'Strana {page}',
  previousPage: 'Předchozí strana',
  nextPage: 'Další strana',
  pageNumber: 'Číslo strany',
  pageCount: '/ {count}',
  zoomOut: 'Oddálit',
  zoomIn: 'Přiblížit',
  fitWidth: 'Přizpůsobit šířce',
  pageFailed: 'Tuto stranu se nepodařilo vykreslit',
  notPaged: 'Tento soubor není čitelný dokument DjVu ani XPS',
  djvuIndirect: 'Tento soubor DjVu má své strany v jiných souborech',
  xpsProtected: 'Tento dokument XPS je chráněný a nelze jej otevřít',
  pdfNoText: 'PDF obsahuje obrázky stran, jeho text nelze vybrat',
} satisfies Record<keyof typeof en, string>
