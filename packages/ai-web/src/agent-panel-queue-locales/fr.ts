// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Modifications en attente',
  count: '{count} / {max}',
  locate: 'Localiser le passage',
  edit: 'Modifier l’instruction',
  instruction: 'Instruction',
  discard: 'Abandonner la modification en attente',
  clear: 'Vider la file',
  confirmClear: 'Abandonner toutes les modifications en attente ? Nombre : {count}',
  send: 'Envoyer les modifications en attente',
  orphan: 'Le passage d’origine n’est plus disponible.',
  unavailable:
    'Les modifications en attente n’ont pas pu être préparées. Vérifiez la file et réessayez.',
  fold: 'Afficher ou masquer les modifications en attente',
} satisfies AgentPanelQueueStrings
