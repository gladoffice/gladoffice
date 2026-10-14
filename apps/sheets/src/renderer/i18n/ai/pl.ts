// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const pl = {
  aiOpenAssistant: 'Otwórz asystenta AI',
  aiAskBtn: 'Zapytaj AI',
  aiCheckBtn: 'Kontrola AI',
  aiCheckPrompt:
    'Sprawdź ten arkusz pod kątem problemów: 1) błędy formuł (#REF!, #DIV/0! itd.), zakresy nieobejmujące wszystkich danych, brakujące kolumny w wierszach sum; 2) liczby i tekst wymieszane w jednej kolumnie, niespójne formaty dat, wyraźne wartości odstające i zduplikowane wiersze; 3) sumy niezgodne ze szczegółami, kolumny procentowe niesumujące się do 100%. Wypisz znalezione problemy i zaproponuj poprawki',
  aiAnalyzeBtn: 'Analiza AI',
  aiAnalyzePrompt: 'Przeanalizuj dane w tym arkuszu i podsumuj kluczowe wnioski, trendy i anomalie',
  aiComposerPlaceholder: 'Poproś AI o analizę lub zmianę tego skoroszytu…',
  aiSend: 'Wyślij',
  aiCancel: 'Anuluj',
  aiToolWorkbookContext: 'Odczyt informacji o skoroszycie',
  aiToolReadRange: 'Odczyt zakresu',
  aiToolReadRangeOf: 'Odczyt zakresu {range}',
  aiToolAggregate: 'Agregacja zakresu',
  aiToolAggregateOf: 'Agregacja zakresu {range}',
  aiToolLoadGuide: 'Ładowanie przewodnika',
  aiToolLoadGuideOf: 'Ładowanie przewodników {names}',
  aiToolReadFormats: 'Odczyt formatów',
  aiToolReadFormatsOf: 'Odczyt formatów {range}',
  aiToolSheetFeatures: 'Odczyt stanu funkcji arkusza',
  aiToolReadCells: 'Odczyt komórek',
  aiToolReadCellsCount: 'Odczyt {count} komórek',
  aiToolPropose: 'Tworzenie planu zmian',
  aiToolCreateDocument: 'Utwórz nowy plik',
  aiToolFindCells: 'Wyszukaj komórki',
  aiToolFindCellsOf: 'Wyszukano „{query}” ({count} dopasowań)',
  aiToolFindErrors: 'Sprawdzono błędy formuł (znaleziono: {count})',
  aiToolSelectRange: 'Zaznacz zakres',
  aiToolSelectRangeOf: 'Zaznaczono {range}',
  aiToolTracePrecedents: 'Śledź poprzedniki',
  aiToolTracePrecedentsOf: 'Poprzedniki {address}',
  aiToolTraceDependents: 'Śledź zależne',
  aiToolTraceDependentsOf: 'Komórki zależne od {address} ({count})',
} satisfies Record<keyof typeof zh, string>
