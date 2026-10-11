// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Assistente IA',
  close: 'Chiudi il pannello IA',
  conversation: 'Conversazione',
  you: 'Tu',
  assistant: 'Assistente',
  empty: 'Fai una domanda o descrivi una modifica a questo documento.',
  prompt: 'Il tuo messaggio',
  placeholder: 'Cosa vorresti fare?',
  send: 'Invia',
  stop: 'Interrompi',
  preparing: 'Preparazione della richiesta…',
  running: 'Elaborazione in corso…',
  stopping: 'Interruzione e verifica delle modifiche completate…',
  indeterminate: 'Lo stato delle modifiche è incerto. Verificalo prima di continuare.',
  disposed: 'Questa sessione del documento è stata chiusa.',
  reconcile: 'Verifica lo stato delle modifiche',
  attach: 'Allega file',
  attaching: 'Preparazione degli allegati…',
  attachments: 'Allegati',
  removeAttachment: 'Rimuovi {name}',
  selection: 'Contesto selezionato',
  clearSelection: 'Cancella il contesto selezionato',
  queue: 'Coda delle selezioni',
  useSelection: 'Usa {name}',
  removeSelection: 'Rimuovi la selezione {name} dalla coda',
  presets: 'Prompt suggeriti',
  restorePrompt: 'Usa l’ultimo prompt',
  changes: 'Modifiche',
  changeCount: 'Modifiche: {count}',
  undoTool: 'Annulla modifica',
  undoRun: 'Annulla esecuzione',
  undoPending: 'Annullamento in corso…',
  undone: 'Annullato',
  undoConflict:
    'Queste modifiche si sovrappongono a lavori successivi. Non è stato annullato nulla.',
  undoExpired: 'Non è più possibile annullare queste modifiche.',
  undoIndeterminate: 'Lo stato dell’annullamento è incerto. Verificalo prima di continuare.',
  undoTailOnly: 'L’annullamento è disponibile solo finché queste sono le modifiche più recenti.',
  requestFailed: 'Impossibile completare la richiesta. La bozza non inviata è stata conservata.',
  attachmentFailed: 'Impossibile preparare gli allegati.',
  actionFailed: 'Impossibile completare l’azione.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Configura un fornitore nelle impostazioni per inviare una nuova richiesta.',
  tools: 'Attività degli strumenti',
  toolRunning: 'Esecuzione di {name}…',
  toolFailed: 'Errore dello strumento',
  keyboardHint: 'Enter per inviare · Shift+Enter per una nuova riga · Esc per interrompere',
  noSaveNote: 'Le modifiche dell’IA non vengono salvate automaticamente.',
  copyReply: 'Copia risposta',
  copied: 'Copiato',
  continue: 'Continua',
  incomplete: 'La risposta si è interrotta prima di essere completata.',
  trackRevisions: 'Registra le modifiche dell’IA come revisioni',
} satisfies AgentPanelStrings
