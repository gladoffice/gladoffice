// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Dokumentseiten',
  pageLabel: 'Seite {page}',
  previousPage: 'Vorherige Seite',
  nextPage: 'Nächste Seite',
  pageNumber: 'Seitennummer',
  pageCount: '/ {count}',
  zoomOut: 'Verkleinern',
  zoomIn: 'Vergrößern',
  fitWidth: 'An Breite anpassen',
  pageFailed: 'Diese Seite konnte nicht gezeichnet werden',
  notPaged: 'Diese Datei ist kein lesbares DjVu- oder XPS-Dokument',
  djvuIndirect: 'Diese DjVu-Datei speichert ihre Seiten in anderen Dateien',
  xpsProtected: 'Dieses XPS-Dokument ist geschützt und kann nicht geöffnet werden',
  pdfNoText: 'Das PDF enthält Bilder der Seiten; der Text kann nicht ausgewählt werden',
} satisfies Record<keyof typeof en, string>
