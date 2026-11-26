// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  unreadable: 'यह सूत्र पढ़ा नहीं जा सका। LaTeX कोड की जाँच करें।',
  unknownCommand: 'वर्ण {n} पर अज्ञात कमांड “{name}”।',
  unknownEnvironment: 'वर्ण {n} पर अज्ञात परिवेश “{name}”।',
  missingClose: 'वर्ण {n} पर “{name}” का समापन चिह्न नहीं है।',
  unmatchedClose: 'वर्ण {n} पर “{name}” के लिए मेल खाता प्रारंभ चिह्न नहीं है।',
  missingArgument: 'वर्ण {n} पर “{name}” के लिए आर्ग्युमेंट चाहिए।',
  missingEnd: 'वर्ण {n} पर शुरू हुआ परिवेश “{name}” समाप्त नहीं किया गया है।',
  badDelimiter: 'वर्ण {n} पर “{name}” को कोष्ठक की तरह इस्तेमाल नहीं किया जा सकता।',
  unexpected: 'वर्ण {n} पर अनपेक्षित “{name}”।',
} satisfies Record<keyof typeof en, string>
