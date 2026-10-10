// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/nl.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'AI-controle',
    prompt:
      'Controleer dit blad op problemen: 1) formulefouten (#REF!, #DIV/0!, enz.), bereiken die niet alle gegevens dekken, ontbrekende kolommen in totaalrijen; 2) cijfers en tekst gemengd in één kolom, inconsistente datumnotaties, duidelijke uitschieters en dubbele rijen; 3) totalen die niet kloppen met de detailregels, percentagekolommen die niet optellen tot 100%. Som de gevonden problemen op en stel correcties voor',
  },
  'sheets.analyze': {
    label: 'AI-analyse',
    prompt:
      'Analyseer de gegevens in dit blad en vat de belangrijkste bevindingen, trends en afwijkingen samen',
  },
  'sheets.translate': {
    label: 'Vertalen',
    prompt:
      'Vertaal de tekst in het geselecteerde bereik naar {language} en schrijf de vertalingen terug in dezelfde cellen.',
  },
} satisfies AgentPanelSheetsPresetStrings
