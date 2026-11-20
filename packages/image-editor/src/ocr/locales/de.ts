// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  ocrMenu: 'Text erkennen (OCR)',
  ocrTitle: 'Text erkennen',
  ocrLanguage: 'Sprache',
  ocrArea: 'Bereich',
  ocrAreaSelection: 'Auswahl',
  ocrAreaWhole: 'Ganzes Bild',
  ocrRecognise: 'Erkennen',
  ocrRecognising: 'Text wird erkannt… {percent}',
  ocrResult: 'Erkannter Text',
  ocrNothing: 'Kein Text gefunden.',
  ocrFailed:
    'Der Text konnte nicht erkannt werden. Bitte die Verbindung prüfen und erneut versuchen.',
  ocrCopied: 'Kopiert',
  ocrAddLayers: 'Als Textebenen hinzufügen',
} satisfies Record<keyof typeof en, string>
