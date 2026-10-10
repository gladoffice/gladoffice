// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Modifiche in coda',
  count: '{count} / {max}',
  locate: 'Trova il passaggio',
  edit: 'Modifica l’istruzione',
  instruction: 'Istruzione',
  discard: 'Scarta la modifica in coda',
  clear: 'Svuota la coda',
  confirmClear: 'Scartare tutte le modifiche in coda? Numero: {count}',
  send: 'Invia le modifiche in coda',
  orphan: 'Il passaggio originale non è più disponibile.',
  unavailable: 'Impossibile preparare le modifiche in coda. Controlla la coda e riprova.',
  fold: 'Mostra o nascondi le modifiche in coda',
} satisfies AgentPanelQueueStrings
