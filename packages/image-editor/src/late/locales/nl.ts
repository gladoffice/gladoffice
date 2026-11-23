// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Draaien met instelbare hoek',
  rotateAngleField: 'Hoek',
  rotateAngleHint: 'Een positieve waarde draait met de klok mee, een negatieve tegen de klok in.',
  transform: 'Transformeren',
  adjustments: 'Aanpassingen',
  imageRotation: 'Afbeelding draaien',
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
  aiFill: 'AI',
  aiFillHint:
    'Verwijder met een AI-model een object of oneffenheid. Het model wordt bij het eerste gebruik gedownload (ongeveer 14 MB).',
  aiFillHintInApp: 'Verwijder met een AI-model een object of oneffenheid.',
  searchCommands: 'Opdrachten zoeken',
  regions: 'Wisselen tussen de bovenbalk en de editor',
} satisfies Record<keyof typeof en, string>
