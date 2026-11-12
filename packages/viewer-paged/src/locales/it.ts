// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: 'Pagine del documento',
  pageLabel: 'Pagina {page}',
  previousPage: 'Pagina precedente',
  nextPage: 'Pagina successiva',
  pageNumber: 'Numero di pagina',
  pageCount: '/ {count}',
  zoomOut: 'Riduci',
  zoomIn: 'Ingrandisci',
  fitWidth: 'Adatta alla larghezza',
  pageFailed: 'Non è stato possibile disegnare questa pagina',
  notPaged: 'Questo file non è un documento DjVu o XPS leggibile',
  djvuIndirect: 'Questo file DjVu conserva le sue pagine in altri file',
  xpsProtected: 'Questo documento XPS è protetto e non può essere aperto',
  pdfNoText: 'Il PDF contiene immagini delle pagine; il testo non può essere selezionato',
} satisfies Record<keyof typeof en, string>
