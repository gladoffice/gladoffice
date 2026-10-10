// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation and branding.
import type { zh } from './zh'

export const it = {
  aiOpenAssistant: "Apri l'assistente IA",
  aiAskBtn: "Chiedi all'IA",
  aiCheckBtn: 'Verifica IA',
  aiCheckPrompt:
    'Controlla questo foglio alla ricerca di problemi: 1) errori nelle formule (#REF!, #DIV/0!, ecc.), intervalli che non coprono tutti i dati, colonne mancanti nelle righe dei totali; 2) numeri e testo mescolati nella stessa colonna, formati data incoerenti, valori anomali evidenti e righe duplicate; 3) totali che non corrispondono al dettaglio, colonne di percentuali che non sommano al 100%. Elenca i problemi trovati e suggerisci le correzioni',
  aiAnalyzeBtn: 'Analisi IA',
  aiAnalyzePrompt:
    'Analizza i dati di questo foglio e riassumi risultati chiave, tendenze e anomalie',
  aiComposerPlaceholder: "Chiedi all'IA di analizzare o modificare questa cartella di lavoro…",
  aiSend: 'Invia',
  aiCancel: 'Annulla',
  aiToolWorkbookContext: 'Lettura delle informazioni della cartella di lavoro',
  aiToolReadRange: "Lettura dell'intervallo",
  aiToolReadRangeOf: "Lettura dell'intervallo {range}",
  aiToolAggregate: "Aggregazione dell'intervallo",
  aiToolAggregateOf: "Aggregazione dell'intervallo {range}",
  aiToolLoadGuide: 'Caricamento della guida',
  aiToolLoadGuideOf: 'Caricamento delle guide {names}',
  aiToolReadFormats: 'Lettura dei formati',
  aiToolReadFormatsOf: 'Lettura dei formati {range}',
  aiToolSheetFeatures: 'Lettura dello stato delle funzionalità del foglio',
  aiToolReadCells: 'Lettura delle celle',
  aiToolReadCellsCount: 'Lettura di {count} celle',
  aiToolPropose: "Creazione dell'anteprima delle modifiche",
  aiToolCreateDocument: 'Crea nuovo file',
  aiToolCreatedDocument: '{name} creato',
  aiToolFindCells: 'Cerca celle',
  aiToolFindCellsOf: 'Ricerca di "{query}" ({count} corrispondenze)',
  aiToolFindErrors: 'Scansione errori di formula ({count})',
  aiToolSelectRange: 'Seleziona intervallo',
  aiToolSelectRangeOf: 'Selezionato {range}',
  aiToolTracePrecedents: 'Individua precedenti',
  aiToolTracePrecedentsOf: 'Precedenti di {address}',
  aiToolTraceDependents: 'Individua dipendenti',
  aiToolTraceDependentsOf: 'Dipendenti di {address} ({count})',
} satisfies Record<keyof typeof zh, string>
