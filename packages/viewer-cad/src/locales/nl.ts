// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  drawing: 'Tekening',
  fit: 'Passend',
  zoomIn: 'Inzoomen',
  zoomOut: 'Uitzoomen',
  layers: 'Lagen',
  lightGround: 'Lichte achtergrond',
  darkGround: 'Donkere achtergrond',
  errorTooLarge: 'Deze tekening is te groot om weer te geven',
  errorUnreadable: 'Dit bestand is geen DXF-tekening die GladOffice kan lezen',
  saveFailed: 'Deze tekening kon niet in deze indeling worden opgeslagen',
  pdfTextLeftOut:
    'Sommige tekst bevat tekens die het PDF-lettertype niet kan schrijven en is weggelaten',
} satisfies Record<keyof typeof en, string>
