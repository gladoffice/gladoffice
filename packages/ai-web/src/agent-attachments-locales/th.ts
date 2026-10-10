// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported:
    'This file type cannot be attached. Attach text, Word, Excel, PowerPoint or PDF files.', // i18n: untranslated
  needsOcr: 'Turn on text recognition (OCR) to attach images.', // i18n: untranslated
  fileTooLarge: 'This file is too large to attach.', // i18n: untranslated
  totalTooLarge: 'The attached files are too large in total. Remove one and try again.', // i18n: untranslated
  tooMany: 'Too many files are attached. Remove one and try again.', // i18n: untranslated
  unavailable: 'Attachments are not available right now.', // i18n: untranslated
  ocrToggle: 'Recognize text in images and scanned pages (OCR, on this device)', // i18n: untranslated
} satisfies AgentAttachmentStrings
