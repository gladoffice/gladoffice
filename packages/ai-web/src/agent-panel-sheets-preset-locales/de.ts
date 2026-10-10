// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/de.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'KI-Prüfung',
    prompt:
      'Prüfe dieses Blatt auf Probleme: 1) Formelfehler (#REF!, #DIV/0! usw.), Bezüge, die nicht alle Daten abdecken, fehlende Spalten in Summenzeilen; 2) Zahlen und Text in derselben Spalte gemischt, uneinheitliche Datumsformate, offensichtliche Ausreißer und doppelte Zeilen; 3) Summen, die nicht zu den Detailzeilen passen, Prozentspalten, die nicht 100 % ergeben. Liste die gefundenen Probleme auf und schlage Korrekturen vor',
  },
  'sheets.analyze': {
    label: 'KI-Analyse',
    prompt:
      'Analysiere die Daten in diesem Blatt und fasse wichtige Erkenntnisse, Trends und Auffälligkeiten zusammen',
  },
  'sheets.translate': {
    label: 'Übersetzen',
    prompt:
      'Übersetze den Text der Auswahl nach {language} und schreibe die Übersetzungen in dieselben Zellen zurück.',
  },
} satisfies AgentPanelSheetsPresetStrings
