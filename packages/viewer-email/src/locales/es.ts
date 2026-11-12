// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'De',
  to: 'Para',
  cc: 'Cc',
  date: 'Fecha',
  subject: 'Asunto',
  noSubject: '(sin asunto)',
  attachments: 'Archivos adjuntos',
  openAttachment: 'Abrir',
  saveAttachment: 'Guardar',
  openAttachmentNamed: 'Abrir {name}',
  saveAttachmentNamed: 'Guardar {name}',
  body: 'Mensaje',
  notMessage: 'Este archivo no es un mensaje de correo electrónico legible',
} satisfies Record<keyof typeof en, string>
