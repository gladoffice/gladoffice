// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'De',
  to: 'Para',
  cc: 'Cc',
  date: 'Data',
  subject: 'Assunto',
  noSubject: '(sem assunto)',
  attachments: 'Anexos',
  openAttachment: 'Abrir',
  saveAttachment: 'Salvar',
  openAttachmentNamed: 'Abrir {name}',
  saveAttachmentNamed: 'Salvar {name}',
  body: 'Mensagem',
  notMessage: 'Este arquivo não é uma mensagem de e-mail que possa ser lida',
} satisfies Record<keyof typeof en, string>
