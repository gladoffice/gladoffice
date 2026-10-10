// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Wartende Änderungen',
  count: '{count} / {max}',
  locate: 'Textstelle anzeigen',
  edit: 'Anweisung bearbeiten',
  instruction: 'Anweisung',
  discard: 'Änderung in der Warteschlange verwerfen',
  clear: 'Warteschlange leeren',
  confirmClear: 'Alle Änderungen in der Warteschlange verwerfen? Anzahl: {count}',
  send: 'Änderungen aus der Warteschlange senden',
  orphan: 'Die ursprüngliche Textstelle ist nicht mehr verfügbar.',
  unavailable:
    'Die Änderungen in der Warteschlange konnten nicht vorbereitet werden. Prüfen Sie die Warteschlange und versuchen Sie es erneut.',
  fold: 'Änderungen in der Warteschlange ein- oder ausblenden',
} satisfies AgentPanelQueueStrings
