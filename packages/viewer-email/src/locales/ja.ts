// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: '差出人',
  to: '宛先',
  cc: 'Cc',
  date: '日付',
  subject: '件名',
  noSubject: '(件名なし)',
  attachments: '添付ファイル',
  openAttachment: '開く',
  saveAttachment: '保存',
  openAttachmentNamed: '{name}を開く',
  saveAttachmentNamed: '{name}を保存',
  body: 'メッセージ',
  notMessage: 'このファイルは読み込めるメールメッセージではありません',
} satisfies Record<keyof typeof en, string>
