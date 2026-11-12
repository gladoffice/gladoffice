// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Od',
  to: 'Komu',
  cc: 'Kopie',
  date: 'Datum',
  subject: 'Předmět',
  noSubject: '(bez předmětu)',
  attachments: 'Přílohy',
  openAttachment: 'Otevřít',
  saveAttachment: 'Uložit',
  openAttachmentNamed: 'Otevřít {name}',
  saveAttachmentNamed: 'Uložit {name}',
  body: 'Zpráva',
  notMessage: 'Tento soubor není e-mailová zpráva, kterou lze přečíst',
} satisfies Record<keyof typeof en, string>
