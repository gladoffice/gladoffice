// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'De',
  to: 'À',
  cc: 'Cc',
  date: 'Date',
  subject: 'Objet',
  noSubject: '(sans objet)',
  attachments: 'Pièces jointes',
  openAttachment: 'Ouvrir',
  saveAttachment: 'Enregistrer',
  openAttachmentNamed: 'Ouvrir {name}',
  saveAttachmentNamed: 'Enregistrer {name}',
  body: 'Message',
  notMessage: 'Ce fichier n’est pas un e-mail lisible',
} satisfies Record<keyof typeof en, string>
