// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const de = {
  aiOpenAssistant: 'KI-Assistenten öffnen',
  aiAskBtn: 'KI fragen',
  aiCheckBtn: 'KI-Prüfung',
  aiCheckPrompt:
    'Prüfe dieses Blatt auf Probleme: 1) Formelfehler (#REF!, #DIV/0! usw.), Bezüge, die nicht alle Daten abdecken, fehlende Spalten in Summenzeilen; 2) Zahlen und Text in derselben Spalte gemischt, uneinheitliche Datumsformate, offensichtliche Ausreißer und doppelte Zeilen; 3) Summen, die nicht zu den Detailzeilen passen, Prozentspalten, die nicht 100 % ergeben. Liste die gefundenen Probleme auf und schlage Korrekturen vor',
  aiAnalyzeBtn: 'KI-Analyse',
  aiAnalyzePrompt:
    'Analysiere die Daten in diesem Blatt und fasse wichtige Erkenntnisse, Trends und Auffälligkeiten zusammen',
  aiComposerPlaceholder: 'Bitten Sie die KI, diese Arbeitsmappe zu analysieren oder zu ändern…',
  aiSend: 'Senden',
  aiCancel: 'Abbrechen',
  aiToolWorkbookContext: 'Arbeitsmappeninformationen lesen',
  aiToolReadRange: 'Bereich lesen',
  aiToolReadRangeOf: 'Bereich {range} lesen',
  aiToolAggregate: 'Bereich aggregieren',
  aiToolAggregateOf: 'Bereich {range} aggregieren',
  aiToolLoadGuide: 'Leitfaden laden',
  aiToolLoadGuideOf: 'Leitfäden {names} laden',
  aiToolReadFormats: 'Formate lesen',
  aiToolReadFormatsOf: 'Formate {range} lesen',
  aiToolSheetFeatures: 'Funktionsstatus des Blatts lesen',
  aiToolReadCells: 'Zellen lesen',
  aiToolReadCellsCount: '{count} Zellen lesen',
  aiToolPropose: 'Änderungsvorschau erstellen',
  aiToolCreateDocument: 'Neue Datei erstellen',
  aiToolCreatedDocument: '{name} erstellt',
  aiToolFindCells: 'Zellen suchen',
  aiToolFindCellsOf: '"{query}" gesucht ({count} Treffer)',
  aiToolFindErrors: 'Formelfehler gescannt ({count})',
  aiToolSelectRange: 'Bereich auswählen',
  aiToolSelectRangeOf: '{range} ausgewählt',
  aiToolTracePrecedents: 'Spur zum Vorgänger',
  aiToolTracePrecedentsOf: 'Vorgänger von {address}',
  aiToolTraceDependents: 'Spur zum Nachfolger',
  aiToolTraceDependentsOf: 'Nachfolger von {address} ({count})',
} satisfies Record<keyof typeof zh, string>
