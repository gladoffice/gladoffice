// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Ce type de fichier ne peut pas être joint. Joignez des fichiers texte, Word, Excel, PowerPoint ou PDF.',
  needsOcr: 'Activez la reconnaissance de texte (OCR) pour joindre des images.',
  fileTooLarge: 'Ce fichier est trop volumineux pour être joint.',
  totalTooLarge: 'Les fichiers joints sont trop volumineux au total. Retirez-en un et réessayez.',
  tooMany: 'Trop de fichiers sont joints. Retirez-en un et réessayez.',
  unavailable: 'Les pièces jointes ne sont pas disponibles pour le moment.',
  ocrToggle: 'Reconnaître le texte des images et des pages numérisées (OCR, sur cet appareil)',
} satisfies AgentAttachmentStrings
