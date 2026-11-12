// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  from: 'प्रेषक',
  to: 'प्रति',
  cc: 'प्रतिलिपि (Cc)',
  date: 'दिनांक',
  subject: 'विषय',
  noSubject: '(कोई विषय नहीं)',
  attachments: 'अटैचमेंट',
  openAttachment: 'खोलें',
  saveAttachment: 'सहेजें',
  openAttachmentNamed: '{name} खोलें',
  saveAttachmentNamed: '{name} सहेजें',
  body: 'संदेश',
  notMessage: 'यह फ़ाइल ऐसा ईमेल संदेश नहीं है जिसे पढ़ा जा सके',
} satisfies Record<keyof typeof en, string>
