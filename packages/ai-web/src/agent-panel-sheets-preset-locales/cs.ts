// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/cs.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Kontrola AI',
    prompt:
      'Zkontroluj tento list a najdi problémy: 1) chyby vzorců (#REF!, #DIV/0! atd.), oblasti nepokrývající všechna data, chybějící sloupce v řádcích součtů; 2) čísla a text smíchané v jednom sloupci, nekonzistentní formáty dat, zjevné odlehlé hodnoty a duplicitní řádky; 3) součty neodpovídající detailním řádkům, procentní sloupce, které nedávají dohromady 100 %. Vypiš nalezené problémy a navrhni opravy',
  },
  'sheets.analyze': {
    label: 'Analýza AI',
    prompt: 'Analyzuj data v tomto listu a shrň klíčová zjištění, trendy a anomálie',
  },
  'sheets.translate': {
    label: 'Přeložit',
    prompt:
      'Přelož text ve vybrané oblasti do jazyka {language} a zapiš překlady zpět do stejných buněk.',
  },
} satisfies AgentPanelSheetsPresetStrings
