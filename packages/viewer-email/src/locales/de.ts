// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Von',
  to: 'An',
  cc: 'Cc',
  date: 'Datum',
  subject: 'Betreff',
  noSubject: '(kein Betreff)',
  attachments: 'Anhänge',
  openAttachment: 'Öffnen',
  saveAttachment: 'Speichern',
  openAttachmentNamed: '{name} öffnen',
  saveAttachmentNamed: '{name} speichern',
  body: 'Nachricht',
  notMessage: 'Diese Datei ist keine lesbare E-Mail-Nachricht',
} satisfies Record<keyof typeof en, string>
