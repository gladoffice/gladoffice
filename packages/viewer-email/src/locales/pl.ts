// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Od',
  to: 'Do',
  cc: 'Dw',
  date: 'Data',
  subject: 'Temat',
  noSubject: '(brak tematu)',
  attachments: 'Załączniki',
  openAttachment: 'Otwórz',
  saveAttachment: 'Zapisz',
  openAttachmentNamed: 'Otwórz {name}',
  saveAttachmentNamed: 'Zapisz {name}',
  body: 'Wiadomość',
  notMessage: 'Ten plik nie jest wiadomością e-mail, którą można odczytać',
} satisfies Record<keyof typeof en, string>
