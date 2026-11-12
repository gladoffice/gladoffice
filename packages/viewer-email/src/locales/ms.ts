// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Daripada',
  to: 'Kepada',
  cc: 'Cc',
  date: 'Tarikh',
  subject: 'Subjek',
  noSubject: '(tiada subjek)',
  attachments: 'Lampiran',
  openAttachment: 'Buka',
  saveAttachment: 'Simpan',
  openAttachmentNamed: 'Buka {name}',
  saveAttachmentNamed: 'Simpan {name}',
  body: 'Mesej',
  notMessage: 'Fail ini bukan mesej email yang boleh dibaca',
} satisfies Record<keyof typeof en, string>
