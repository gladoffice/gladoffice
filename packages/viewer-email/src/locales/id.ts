// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Dari',
  to: 'Kepada',
  cc: 'Cc',
  date: 'Tanggal',
  subject: 'Subjek',
  noSubject: '(tanpa subjek)',
  attachments: 'Lampiran',
  openAttachment: 'Buka',
  saveAttachment: 'Simpan',
  openAttachmentNamed: 'Buka {name}',
  saveAttachmentNamed: 'Simpan {name}',
  body: 'Pesan',
  notMessage: 'File ini bukan pesan email yang dapat dibaca',
} satisfies Record<keyof typeof en, string>
