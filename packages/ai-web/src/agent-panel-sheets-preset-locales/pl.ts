// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/pl.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Kontrola AI',
    prompt:
      'Sprawdź ten arkusz pod kątem problemów: 1) błędy formuł (#REF!, #DIV/0! itd.), zakresy nieobejmujące wszystkich danych, brakujące kolumny w wierszach sum; 2) liczby i tekst wymieszane w jednej kolumnie, niespójne formaty dat, wyraźne wartości odstające i zduplikowane wiersze; 3) sumy niezgodne ze szczegółami, kolumny procentowe niesumujące się do 100%. Wypisz znalezione problemy i zaproponuj poprawki',
  },
  'sheets.analyze': {
    label: 'Analiza AI',
    prompt: 'Przeanalizuj dane w tym arkuszu i podsumuj kluczowe wnioski, trendy i anomalie',
  },
  'sheets.translate': {
    label: 'Przetłumacz',
    prompt:
      'Przetłumacz tekst z zaznaczonego zakresu na {language} i wpisz tłumaczenia do tych samych komórek.',
  },
} satisfies AgentPanelSheetsPresetStrings
