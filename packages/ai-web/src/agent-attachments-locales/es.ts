// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'No se puede adjuntar este tipo de archivo. Adjunta archivos de texto, Word, Excel, PowerPoint o PDF.',
  needsOcr: 'Activa el reconocimiento de texto (OCR) para adjuntar imágenes.',
  fileTooLarge: 'Este archivo es demasiado grande para adjuntarlo.',
  totalTooLarge:
    'Los archivos adjuntos son demasiado grandes en conjunto. Quita uno e inténtalo de nuevo.',
  tooMany: 'Hay demasiados archivos adjuntos. Quita uno e inténtalo de nuevo.',
  unavailable: 'Los archivos adjuntos no están disponibles ahora mismo.',
  ocrToggle: 'Reconocer texto en imágenes y páginas escaneadas (OCR, en este dispositivo)',
} satisfies AgentAttachmentStrings
