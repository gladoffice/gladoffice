// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Não é possível anexar este tipo de arquivo. Anexe arquivos de texto, Word, Excel, PowerPoint ou PDF.',
  needsOcr: 'Ative o reconhecimento de texto (OCR) para anexar imagens.',
  fileTooLarge: 'Este arquivo é grande demais para ser anexado.',
  totalTooLarge: 'Os arquivos anexados são grandes demais no total. Remova um e tente novamente.',
  tooMany: 'Há arquivos demais anexados. Remova um e tente novamente.',
  unavailable: 'Os anexos não estão disponíveis no momento.',
  ocrToggle: 'Reconhecer texto em imagens e páginas digitalizadas (OCR, neste dispositivo)',
} satisfies AgentAttachmentStrings
