// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Tekst herkennen (OCR)',
  ocrTitle: 'Tekst herkennen',
  ocrLanguage: 'Taal',
  ocrArea: 'Gebied',
  ocrAreaSelection: 'Selectie',
  ocrAreaWhole: 'Hele afbeelding',
  ocrRecognise: 'Herkennen',
  ocrRecognising: 'Tekst wordt herkend… {percent}',
  ocrResult: 'Herkende tekst',
  ocrNothing: 'Geen tekst gevonden.',
  ocrFailed: 'De tekst kon niet worden herkend. Controleer de verbinding en probeer het opnieuw.',
  ocrCopied: 'Gekopieerd',
  ocrAddLayers: 'Toevoegen als tekstlagen',
} satisfies Record<keyof typeof en, string>
