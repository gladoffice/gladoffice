// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: copied verbatim from apps/sheets/src/renderer/i18n/{ai,app}/it.ts.
import type { AgentPanelSheetsPresetStrings } from '../agent-panel-sheets-preset-strings'

export default {
  'sheets.check': {
    label: 'Verifica IA',
    prompt:
      'Controlla questo foglio alla ricerca di problemi: 1) errori nelle formule (#REF!, #DIV/0!, ecc.), intervalli che non coprono tutti i dati, colonne mancanti nelle righe dei totali; 2) numeri e testo mescolati nella stessa colonna, formati data incoerenti, valori anomali evidenti e righe duplicate; 3) totali che non corrispondono al dettaglio, colonne di percentuali che non sommano al 100%. Elenca i problemi trovati e suggerisci le correzioni',
  },
  'sheets.analyze': {
    label: 'Analisi IA',
    prompt: 'Analizza i dati di questo foglio e riassumi risultati chiave, tendenze e anomalie',
  },
  'sheets.translate': {
    label: 'Traduci',
    prompt:
      "Traduci il testo dell'intervallo selezionato in {language} e riscrivi le traduzioni nelle stesse celle.",
  },
} satisfies AgentPanelSheetsPresetStrings
