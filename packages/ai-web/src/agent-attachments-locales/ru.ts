// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'Файл такого типа нельзя прикрепить. Прикрепляйте текстовые файлы, файлы Word, Excel, PowerPoint или PDF.',
  needsOcr: 'Чтобы прикреплять изображения, включите распознавание текста (OCR).',
  fileTooLarge: 'Этот файл слишком большой, чтобы его прикрепить.',
  totalTooLarge: 'Прикреплённые файлы слишком велики в сумме. Удалите один и повторите попытку.',
  tooMany: 'Прикреплено слишком много файлов. Удалите один и повторите попытку.',
  unavailable: 'Вложения сейчас недоступны.',
  ocrToggle:
    'Распознавать текст на изображениях и отсканированных страницах (OCR, на этом устройстве)',
} satisfies AgentAttachmentStrings
