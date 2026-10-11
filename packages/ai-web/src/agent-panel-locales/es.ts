// SPDX-License-Identifier: Apache-2.0
import type { AgentPanelStrings } from '../agent-panel-strings'

export default {
  title: 'Asistente de IA',
  close: 'Cerrar el panel de IA',
  conversation: 'Conversación',
  you: 'Tú',
  assistant: 'Asistente',
  empty: 'Haz una pregunta o describe un cambio en este documento.',
  prompt: 'Tu mensaje',
  placeholder: '¿Qué te gustaría hacer?',
  send: 'Enviar',
  stop: 'Detener',
  preparing: 'Preparando tu solicitud…',
  running: 'Trabajando…',
  stopping: 'Deteniendo y comprobando los cambios realizados…',
  indeterminate: 'El estado de los cambios es incierto. Compruébalo antes de continuar.',
  disposed: 'Esta sesión del documento se ha cerrado.',
  reconcile: 'Comprobar el estado de los cambios',
  attach: 'Adjuntar archivos',
  attaching: 'Preparando los archivos adjuntos…',
  attachments: 'Archivos adjuntos',
  removeAttachment: 'Quitar {name}',
  selection: 'Contexto seleccionado',
  clearSelection: 'Borrar el contexto seleccionado',
  queue: 'Cola de selecciones',
  useSelection: 'Usar {name}',
  removeSelection: 'Quitar la selección {name} de la cola',
  presets: 'Prompts sugeridos',
  restorePrompt: 'Usar el último prompt',
  changes: 'Cambios',
  changeCount: 'Cambios: {count}',
  undoTool: 'Deshacer el cambio',
  undoRun: 'Deshacer la ejecución',
  undoPending: 'Deshaciendo…',
  undone: 'Deshecho',
  undoConflict: 'Estos cambios se solapan con trabajos posteriores. No se ha deshecho nada.',
  undoExpired: 'Ya no se pueden deshacer estos cambios.',
  undoIndeterminate:
    'El estado de la operación de deshacer es incierto. Compruébalo antes de continuar.',
  undoTailOnly: 'Solo se pueden deshacer mientras sean las ediciones más recientes.',
  requestFailed: 'No se pudo completar la solicitud. Se conserva tu borrador sin enviar.',
  attachmentFailed: 'No se pudieron preparar los archivos adjuntos.',
  actionFailed: 'No se pudo completar la acción.',
  providerUnauthorized:
    'The provider rejected the API key. Check the key and its permissions in AI settings.', // i18n: untranslated
  providerRateLimited:
    'The provider’s rate limit or quota was reached. Wait a moment or check your plan, then try again.', // i18n: untranslated
  providerUnreachable:
    'The provider could not be reached. Check your connection. A custom endpoint must allow requests from this app (CORS).', // i18n: untranslated
  providerError: 'The provider returned an error. Check the model ID and endpoint in AI settings.', // i18n: untranslated
  providerUnavailable: 'Configura un proveedor en los ajustes para enviar una nueva solicitud.',
  tools: 'Actividad de las herramientas',
  toolRunning: 'Ejecutando {name}…',
  toolFailed: 'La herramienta falló',
  keyboardHint: 'Enter para enviar · Shift+Enter para una nueva línea · Esc para detener',
  noSaveNote: 'Los cambios de la IA no se guardan automáticamente.',
  copyReply: 'Copiar respuesta',
  copied: 'Copiado',
  continue: 'Continuar',
  incomplete: 'La respuesta se detuvo antes de terminar.',
  trackRevisions: 'Registrar las ediciones de la IA con control de cambios',
} satisfies AgentPanelStrings
