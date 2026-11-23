// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  rotateAngle: 'Drehen mit Winkelangabe',
  rotateAngleField: 'Winkel',
  rotateAngleHint: 'Positive Werte: im Uhrzeigersinn. Negative Werte: gegen den Uhrzeigersinn.',
  transform: 'Transformieren',
  adjustments: 'Anpassungen',
  imageRotation: 'Bilddrehung',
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
  aiFill: 'AI',
  aiFillHint:
    'Entfernt Objekte oder Bildfehler mit einem KI-Modell. Beim ersten Einsatz wird das Modell heruntergeladen (ca. 14 MB).',
  aiFillHintInApp: 'Entfernt Objekte oder Bildfehler mit einem KI-Modell.',
  searchCommands: 'Befehle suchen',
  regions: 'Zwischen der oberen Leiste und dem Editor wechseln',
  fontOnDevice: 'Auf diesem Gerät',
  fontGladOffice: 'GladOffice-Schriften',
  fontInDocument: 'In diesem Dokument',
  fontShowAll: 'Alle Schriften auf diesem Gerät anzeigen',
  fontUnavailable: 'Auf diesem Gerät nicht verfügbar',
  fontSearch: '{count} Schriften durchsuchen…',
  fontNoMatch: 'Keine passenden Schriften',
} satisfies Record<keyof typeof en, string>
