// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const cs = {
  aiOpenAssistant: 'Otevřít asistenta AI',
  aiAskBtn: 'Zeptat se AI',
  aiCheckBtn: 'Kontrola AI',
  aiCheckPrompt:
    'Zkontroluj tento list a najdi problémy: 1) chyby vzorců (#REF!, #DIV/0! atd.), oblasti nepokrývající všechna data, chybějící sloupce v řádcích součtů; 2) čísla a text smíchané v jednom sloupci, nekonzistentní formáty dat, zjevné odlehlé hodnoty a duplicitní řádky; 3) součty neodpovídající detailním řádkům, procentní sloupce, které nedávají dohromady 100 %. Vypiš nalezené problémy a navrhni opravy',
  aiAnalyzeBtn: 'Analýza AI',
  aiAnalyzePrompt: 'Analyzuj data v tomto listu a shrň klíčová zjištění, trendy a anomálie',
  aiComposerPlaceholder: 'Požádejte AI o analýzu nebo úpravu tohoto sešitu…',
  aiSend: 'Odeslat',
  aiCancel: 'Zrušit',
  aiToolWorkbookContext: 'Načtení informací o sešitu',
  aiToolReadRange: 'Načtení oblasti',
  aiToolReadRangeOf: 'Načtení oblasti {range}',
  aiToolAggregate: 'Agregace oblasti',
  aiToolAggregateOf: 'Agregace oblasti {range}',
  aiToolLoadGuide: 'Načtení průvodce',
  aiToolLoadGuideOf: 'Načtení průvodců {names}',
  aiToolReadFormats: 'Načtení formátů',
  aiToolReadFormatsOf: 'Načtení formátů {range}',
  aiToolSheetFeatures: 'Načtení stavu funkcí listu',
  aiToolReadCells: 'Načtení buněk',
  aiToolReadCellsCount: 'Načteno buněk: {count}',
  aiToolPropose: 'Sestavení plánu změn',
  aiToolCreateDocument: 'Vytvoření nového souboru',
  aiToolFindCells: 'Hledání buněk',
  aiToolFindCellsOf: 'Nalezeno „{query}“ (shod: {count})',
  aiToolFindErrors: 'Kontrola chyb vzorců dokončena (nalezeno: {count})',
  aiToolSelectRange: 'Výběr oblasti',
  aiToolSelectRangeOf: 'Vybráno {range}',
  aiToolTracePrecedents: 'Sledování předchůdců',
  aiToolTracePrecedentsOf: 'Vysledováni předchůdci buňky {address}',
  aiToolTraceDependents: 'Sledování následníků',
  aiToolTraceDependentsOf: 'Vysledováni následníci buňky {address} ({count})',
} satisfies Record<keyof typeof zh, string>
