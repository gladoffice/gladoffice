// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { zh } from './zh'

export const nl = {
  aiOpenAssistant: 'AI-assistent openen',
  aiAskBtn: 'Vraag AI',
  aiCheckBtn: 'AI-controle',
  aiCheckPrompt:
    'Controleer dit blad op problemen: 1) formulefouten (#REF!, #DIV/0!, enz.), bereiken die niet alle gegevens dekken, ontbrekende kolommen in totaalrijen; 2) cijfers en tekst gemengd in één kolom, inconsistente datumnotaties, duidelijke uitschieters en dubbele rijen; 3) totalen die niet kloppen met de detailregels, percentagekolommen die niet optellen tot 100%. Som de gevonden problemen op en stel correcties voor',
  aiAnalyzeBtn: 'AI-analyse',
  aiAnalyzePrompt:
    'Analyseer de gegevens in dit blad en vat de belangrijkste bevindingen, trends en afwijkingen samen',
  aiComposerPlaceholder: 'Vraag de AI om deze werkmap te analyseren of te wijzigen…',
  aiSend: 'Verzenden',
  aiCancel: 'Annuleren',
  aiToolWorkbookContext: 'Werkmapgegevens lezen',
  aiToolReadRange: 'Bereik lezen',
  aiToolReadRangeOf: 'Bereik {range} lezen',
  aiToolAggregate: 'Bereik aggregeren',
  aiToolAggregateOf: 'Bereik {range} aggregeren',
  aiToolLoadGuide: 'Handleiding laden',
  aiToolLoadGuideOf: 'Handleidingen {names} laden',
  aiToolReadFormats: 'Opmaak lezen',
  aiToolReadFormatsOf: 'Opmaak {range} lezen',
  aiToolSheetFeatures: 'Status van bladfuncties lezen',
  aiToolReadCells: 'Cellen lezen',
  aiToolReadCellsCount: '{count} cellen lezen',
  aiToolPropose: 'Wijzigingsplan maken',
  aiToolCreateDocument: 'Nieuw bestand maken',
  aiToolFindCells: 'Cellen zoeken',
  aiToolFindCellsOf: '"{query}" gevonden ({count} overeenkomsten)',
  aiToolFindErrors: 'Gezocht naar formulefouten ({count} gevonden)',
  aiToolSelectRange: 'Bereik selecteren',
  aiToolSelectRangeOf: '{range} geselecteerd',
  aiToolTracePrecedents: 'Broncellen aanwijzen',
  aiToolTracePrecedentsOf: 'Broncellen van {address} aangewezen',
  aiToolTraceDependents: 'Doelcellen aanwijzen',
  aiToolTraceDependentsOf: 'Doelcellen van {address} aangewezen ({count})',
} satisfies Record<keyof typeof zh, string>
