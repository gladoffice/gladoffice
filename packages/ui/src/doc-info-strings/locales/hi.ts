// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  authors: 'लेखक',
  authorName: 'नाम',
  authorRole: 'भूमिका',
  addAuthor: 'लेखक जोड़ें',
  removeAuthor: 'हटाएँ',
  description: 'विवरण',
  language: 'भाषा',
  languageError: 'en या zh-Hans जैसे भाषा टैग लिखें और उन्हें अल्पविराम से अलग करें।',
  limitError: 'अधिकतम 100 प्रविष्टियाँ लिखें, प्रत्येक में अधिकतम 4,096 वर्ण।',
  license: 'लाइसेंस',
  licenseError: 'CC-BY-4.0 या MIT OR Apache-2.0 जैसा SPDX लाइसेंस व्यंजक लिखें।',
  licenseText: 'लाइसेंस का पाठ',
  source: 'स्रोत',
  roleAuthor: 'लेखक',
  roleComposer: 'संगीतकार',
  roleLyricist: 'गीतकार',
  roleArranger: 'संगीत संयोजक',
  roleArtist: 'कलाकार',
  roleEditor: 'संपादक',
  roleTranslator: 'अनुवादक',
  roleIllustrator: 'चित्रकार',
} satisfies Record<keyof typeof en, string>
