// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'จาก',
  to: 'ถึง',
  cc: 'สำเนา',
  date: 'วันที่',
  subject: 'เรื่อง',
  noSubject: '(ไม่มีหัวเรื่อง)',
  attachments: 'ไฟล์แนบ',
  openAttachment: 'เปิด',
  saveAttachment: 'บันทึก',
  openAttachmentNamed: 'เปิด {name}',
  saveAttachmentNamed: 'บันทึก {name}',
  body: 'ข้อความ',
  notMessage: 'ไฟล์นี้ไม่ใช่ข้อความอีเมลที่อ่านได้',
} satisfies Record<keyof typeof en, string>
