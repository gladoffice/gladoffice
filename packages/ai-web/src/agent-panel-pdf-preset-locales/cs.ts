// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelPdfPresetStrings } from '../agent-panel-pdf-preset-strings'

export default {
  'pdf.summarize': {
    label: 'Shrnout',
    prompt:
      'Shrň zachycený výběr, nebo PDF, pokud nebyl zachycen žádný výběr. Další stránky čti pouze tehdy, pokud to rozsah dovoluje. Ponech PDF beze změny.',
  },
  'pdf.key-points': {
    label: 'Klíčové body',
    prompt:
      'Vypiš klíčové body zachyceného výběru, nebo PDF, pokud nebyl zachycen žádný výběr. Ponech PDF beze změny.',
  },
  'pdf.review-summary': {
    label: 'Souhrn revize',
    prompt:
      'Shrň problémy, otázky a následné kroky v zachyceném výběru. Bez výběru přečti PDF a jeho revizní komentáře. Ponech PDF beze změny.',
  },
  'pdf.process-notes': {
    label: 'Zpracovat komentáře',
    prompt:
      'Přečti revizní komentáře PDF v aktuálním rozsahu a navrhni další kroky. Před provedením změn dokumentu, které uživatel nepožadoval, si vyžádej souhlas.',
  },
  'pdf.fill-form': {
    label: 'Vyplnit formulář',
    prompt:
      'Prohlédni upravitelná pole formuláře. Zeptej se na chybějící odpovědi; nikdy si nevymýšlej osobní údaje. Vyplň pouze hodnoty, které uživatel výslovně poskytne. Nikdy nepodepisuj, neukládej ani neexportuj.',
  },
  'pdf.explain': {
    label: 'Vysvětlit výběr',
    prompt: 'Vysvětli pouze zachycený vybraný text. Ponech PDF beze změny.',
  },
  'pdf.translate': {
    label: 'Přeložit výběr',
    prompt:
      'Přelož pouze zachycený vybraný text do jazyka požadovaného uživatelem. Pokud cílový jazyk chybí, zeptej se na něj. Překlad uveď v konverzaci a ponech PDF beze změny, pokud uživatel výslovně nepožádá o nahrazení textu.',
  },
  'pdf.rewrite': {
    label: 'Přeformulovat výběr',
    prompt:
      'Zlepši srozumitelnost zachyceného vybraného textu, aniž by sis vymýšlel fakta nebo měnil jeho význam. Přeformulování použij pouze v tomto zachyceném výběru pomocí nástroje pro nahrazení výběru. Nikdy neukládej ani neexportuj.',
  },
  'pdf.redact': {
    label: 'Redigovat výběr',
    prompt:
      'Proveď skutečnou redakci s odstraněním obsahu pouze u zachyceného vybraného textu pomocí nástroje pro redakci výběru. Nerediguj žádný jiný obsah. Nikdy neukládej ani neexportuj. Uveď, že tuto operaci lze vrátit zpět pouze tehdy, pokud je stále nejnovější úpravou.',
  },
} satisfies AgentPanelPdfPresetStrings
