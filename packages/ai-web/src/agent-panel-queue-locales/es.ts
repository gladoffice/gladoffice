// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelQueueStrings } from '../agent-panel-queue-strings'

export default {
  title: 'Cambios en cola',
  count: '{count} / {max}',
  locate: 'Localizar el fragmento',
  edit: 'Editar la instrucción',
  instruction: 'Instrucción',
  discard: 'Descartar el cambio en cola',
  clear: 'Vaciar la cola',
  confirmClear: '¿Descartar todos los cambios en cola? Cantidad: {count}',
  send: 'Enviar los cambios en cola',
  orphan: 'El fragmento original ya no está disponible.',
  unavailable: 'No se pudieron preparar los cambios en cola. Revisa la cola e inténtalo de nuevo.',
  fold: 'Mostrar u ocultar los cambios en cola',
} satisfies AgentPanelQueueStrings
