// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Disegno',
  fit: 'Adatta',
  zoomIn: 'Ingrandisci',
  zoomOut: 'Riduci',
  layers: 'Livelli',
  lightGround: 'Sfondo chiaro',
  darkGround: 'Sfondo scuro',
  errorTooLarge: 'Questo disegno è troppo grande per essere mostrato',
  errorUnreadable: 'Questo file non è un disegno DXF che GladOffice può leggere',
  saveFailed: 'Non è stato possibile salvare questo disegno in questo formato',
  pdfTextLeftOut:
    'Alcuni testi usano caratteri che il font del PDF non può scrivere e sono stati omessi',
} satisfies Record<keyof typeof en, string>
