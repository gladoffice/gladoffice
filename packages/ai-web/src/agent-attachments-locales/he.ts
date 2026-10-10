// SPDX-License-Identifier: Apache-2.0
import type { AgentAttachmentStrings } from '../agent-attachments-strings'

export default {
  unsupported: 'לא ניתן לצרף סוג קובץ זה. אפשר לצרף קובצי טקסט, Word, Excel, PowerPoint או PDF.',
  needsOcr: 'כדי לצרף תמונות, יש להפעיל זיהוי טקסט (OCR).',
  fileTooLarge: 'הקובץ גדול מדי לצירוף.',
  totalTooLarge: 'הקבצים המצורפים גדולים מדי בסך הכול. יש להסיר אחד ולנסות שוב.',
  tooMany: 'יותר מדי קבצים מצורפים. יש להסיר אחד ולנסות שוב.',
  unavailable: 'צירוף קבצים אינו זמין כרגע.',
  ocrToggle: 'זיהוי טקסט בתמונות ובעמודים סרוקים (OCR, במכשיר זה)',
} satisfies AgentAttachmentStrings
