// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'מאת',
  to: 'אל',
  cc: 'עותק',
  date: 'תאריך',
  subject: 'נושא',
  noSubject: '(ללא נושא)',
  attachments: 'קבצים מצורפים',
  openAttachment: 'פתיחה',
  saveAttachment: 'שמירה',
  openAttachmentNamed: 'פתיחת {name}',
  saveAttachmentNamed: 'שמירת {name}',
  body: 'הודעה',
  notMessage: 'קובץ זה אינו הודעת אימייל שניתן לקרוא',
} satisfies Record<keyof typeof en, string>
