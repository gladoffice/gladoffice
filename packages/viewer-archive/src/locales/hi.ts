// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'आर्काइव की प्रविष्टियाँ',
  filter: 'फ़िल्टर',
  extract: 'निकालें',
  extractAll: 'सभी निकालें',
  name: 'नाम',
  size: 'आकार',
  packed: 'संपीड़ित',
  modified: 'संशोधित',
  empty: 'यह आर्काइव खाली है।',
  noMatch: 'कोई प्रविष्टि मेल नहीं खाती।',
  tooLarge: 'निकालने के लिए बहुत बड़ा',
  unpacking: '{name} निकाल रहे हैं…',
  extracting: '{total} में से {done} निकाले जा रहे हैं…',
  extracted: '{count, plural, one {# फ़ाइल निकाली गई।} other {# फ़ाइलें निकाली गईं।}}',
  encrypted: 'यह आर्काइव एन्क्रिप्टेड है और खोला नहीं जा सकता।',
  rar: 'RAR आर्काइव समर्थित नहीं हैं।',
  unknown: 'यह फ़ाइल ऐसा आर्काइव नहीं है जिसे GladOffice पढ़ सके।',
  corrupt: 'आर्काइव क्षतिग्रस्त है और पढ़ा नहीं जा सकता।',
  method: 'यह प्रविष्टि ऐसे तरीके से संपीड़ित है जिसे GladOffice नहीं खोल सकता।',
  tooLargeEntry: 'यह प्रविष्टि निकालने के लिए बहुत बड़ी है।',
  tooLargeArchive: 'यह आर्काइव खोलने के लिए बहुत बड़ा है।',
  skipped:
    '{count, plural, one {# प्रविष्टि को निकाला नहीं जा सका और छोड़ दिया गया:} other {# प्रविष्टियों को निकाला नहीं जा सका और छोड़ दिया गया:}} {names}',
} satisfies Record<keyof typeof en, string>
