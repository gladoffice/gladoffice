// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Từ',
  to: 'Đến',
  cc: 'Cc',
  date: 'Ngày',
  subject: 'Chủ đề',
  noSubject: '(không có chủ đề)',
  attachments: 'Tệp đính kèm',
  openAttachment: 'Mở',
  saveAttachment: 'Lưu',
  openAttachmentNamed: 'Mở {name}',
  saveAttachmentNamed: 'Lưu {name}',
  body: 'Thư',
  notMessage: 'Tệp này không phải là thư email có thể đọc',
} satisfies Record<keyof typeof en, string>
