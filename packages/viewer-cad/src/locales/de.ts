// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Zeichnung',
  fit: 'Einpassen',
  zoomIn: 'Vergrößern',
  zoomOut: 'Verkleinern',
  layers: 'Ebenen',
  lightGround: 'Heller Hintergrund',
  darkGround: 'Dunkler Hintergrund',
  errorTooLarge: 'Diese Zeichnung ist zu groß für die Anzeige',
  errorUnreadable: 'Diese Datei ist keine DXF-Zeichnung, die GladOffice lesen kann',
  saveFailed: 'Diese Zeichnung konnte nicht in diesem Format gespeichert werden',
  pdfTextLeftOut:
    'Einige Texte enthalten Zeichen, die die PDF-Schriftart nicht schreiben kann, und wurden weggelassen',
} satisfies Record<keyof typeof en, string>
