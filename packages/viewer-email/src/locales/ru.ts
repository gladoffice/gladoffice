// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'От',
  to: 'Кому',
  cc: 'Копия',
  date: 'Дата',
  subject: 'Тема',
  noSubject: '(без темы)',
  attachments: 'Вложения',
  openAttachment: 'Открыть',
  saveAttachment: 'Сохранить',
  openAttachmentNamed: 'Открыть {name}',
  saveAttachmentNamed: 'Сохранить {name}',
  body: 'Сообщение',
  notMessage: 'Этот файл не является электронным письмом, которое можно прочитать',
} satisfies Record<keyof typeof en, string>
