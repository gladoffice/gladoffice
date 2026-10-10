// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'لا يمكن إرفاق هذا النوع من الملفات. أرفق ملفات نصية أو Word أو Excel أو PowerPoint أو PDF.',
  needsOcr: 'فعّل التعرّف على النص (OCR) لإرفاق الصور.',
  fileTooLarge: 'هذا الملف أكبر من أن يُرفق.',
  totalTooLarge: 'حجم الملفات المرفقة كبير جدًا في المجموع. أزل أحدها وحاول مرة أخرى.',
  tooMany: 'عدد الملفات المرفقة كبير جدًا. أزل أحدها وحاول مرة أخرى.',
  unavailable: 'المرفقات غير متاحة حاليًا.',
  ocrToggle: 'التعرّف على النص في الصور والصفحات الممسوحة ضوئيًا (OCR، على هذا الجهاز)',
} satisfies AgentAttachmentStrings
