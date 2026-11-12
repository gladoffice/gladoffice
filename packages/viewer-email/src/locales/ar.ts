// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'من',
  to: 'إلى',
  cc: 'نسخة',
  date: 'التاريخ',
  subject: 'الموضوع',
  noSubject: '(بلا موضوع)',
  attachments: 'المرفقات',
  openAttachment: 'فتح',
  saveAttachment: 'حفظ',
  openAttachmentNamed: 'فتح {name}',
  saveAttachmentNamed: 'حفظ {name}',
  body: 'الرسالة',
  notMessage: 'هذا الملف ليس رسالة بريد إلكتروني يمكن قراءتها',
} satisfies Record<keyof typeof en, string>
