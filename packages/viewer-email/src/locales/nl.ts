// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'Van',
  to: 'Aan',
  cc: 'Cc',
  date: 'Datum',
  subject: 'Onderwerp',
  noSubject: '(geen onderwerp)',
  attachments: 'Bijlagen',
  openAttachment: 'Openen',
  saveAttachment: 'Opslaan',
  openAttachmentNamed: '{name} openen',
  saveAttachmentNamed: '{name} opslaan',
  body: 'Bericht',
  notMessage: 'Dit bestand is geen e-mailbericht dat kan worden gelezen',
} satisfies Record<keyof typeof en, string>
