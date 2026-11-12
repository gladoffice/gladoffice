// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: '发件人',
  to: '收件人',
  cc: '抄送',
  date: '日期',
  subject: '主题',
  noSubject: '(无主题)',
  attachments: '附件',
  openAttachment: '打开',
  saveAttachment: '保存',
  openAttachmentNamed: '打开{name}',
  saveAttachmentNamed: '保存{name}',
  body: '邮件',
  notMessage: '此文件不是可读取的电子邮件',
} satisfies Record<keyof typeof en, string>
