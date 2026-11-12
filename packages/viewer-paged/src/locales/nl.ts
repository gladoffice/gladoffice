// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  document: "Documentpagina's",
  pageLabel: 'Pagina {page}',
  previousPage: 'Vorige pagina',
  nextPage: 'Volgende pagina',
  pageNumber: 'Paginanummer',
  pageCount: '/ {count}',
  zoomOut: 'Uitzoomen',
  zoomIn: 'Inzoomen',
  fitWidth: 'Aanpassen aan breedte',
  pageFailed: 'Deze pagina kon niet worden getekend',
  notPaged: 'Dit bestand is geen leesbaar DjVu- of XPS-document',
  djvuIndirect: "Dit DjVu-bestand bewaart zijn pagina's in andere bestanden",
  xpsProtected: 'Dit XPS-document is beveiligd en kan niet worden geopend',
  pdfNoText: "De PDF bevat afbeeldingen van de pagina's; de tekst kan niet worden geselecteerd",
} satisfies Record<keyof typeof en, string>
