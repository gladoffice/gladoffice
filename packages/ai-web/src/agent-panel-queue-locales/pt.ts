// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Alterações na fila',
  count: '{count} / {max}',
  locate: 'Localizar trecho',
  edit: 'Editar instrução',
  instruction: 'Instrução',
  discard: 'Descartar alteração da fila',
  clear: 'Limpar fila',
  confirmClear: 'Descartar todas as alterações da fila? Quantidade: {count}',
  send: 'Enviar alterações da fila',
  orphan: 'O trecho original não está mais disponível.',
  unavailable: 'Não foi possível preparar as alterações da fila. Revise a fila e tente novamente.',
  fold: 'Mostrar ou ocultar alterações da fila',
} satisfies AgentPanelQueueStrings
