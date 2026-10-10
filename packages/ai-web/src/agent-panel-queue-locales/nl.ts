// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Wijzigingen in wachtrij',
  count: '{count} / {max}',
  locate: 'Tekstgedeelte tonen',
  edit: 'Instructie bewerken',
  instruction: 'Instructie',
  discard: 'Wijziging in wachtrij verwerpen',
  clear: 'Wachtrij wissen',
  confirmClear: 'Alle wijzigingen in de wachtrij verwerpen? Aantal: {count}',
  send: 'Wijzigingen uit wachtrij versturen',
  orphan: 'Het oorspronkelijke tekstgedeelte is niet meer beschikbaar.',
  unavailable:
    'De wijzigingen in de wachtrij konden niet worden voorbereid. Controleer de wachtrij en probeer het opnieuw.',
  fold: 'Wijzigingen in wachtrij tonen of verbergen',
} satisfies AgentPanelQueueStrings
