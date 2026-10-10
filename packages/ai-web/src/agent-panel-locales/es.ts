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
  providerUnavailable: 'Configura un proveedor en los ajustes para enviar una nueva solicitud.',
  tools: 'Actividad de las herramientas',
  toolRunning: 'Ejecutando {name}…',
  toolFailed: 'La herramienta falló',
  keyboardHint: 'Enter para enviar · Shift+Enter para una nueva línea · Esc para detener',
  noSaveNote: 'Los cambios de la IA no se guardan automáticamente.',
  copyReply: 'Copy reply', // i18n: untranslated
  copied: 'Copied', // i18n: untranslated
  continue: 'Continue', // i18n: untranslated
  incomplete: 'The answer stopped before it was finished.', // i18n: untranslated
  trackRevisions: 'Track AI edits as revisions', // i18n: untranslated
} satisfies AgentPanelStrings
