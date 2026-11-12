// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Da',
  to: 'A',
  cc: 'Cc',
  date: 'Data',
  subject: 'Oggetto',
  noSubject: '(nessun oggetto)',
  attachments: 'Allegati',
  openAttachment: 'Apri',
  saveAttachment: 'Salva',
  openAttachmentNamed: 'Apri {name}',
  saveAttachmentNamed: 'Salva {name}',
  body: 'Messaggio',
  notMessage: 'Questo file non è un messaggio di posta elettronica leggibile',
} satisfies Record<keyof typeof en, string>
