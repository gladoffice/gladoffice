// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'ध्वनि प्रभाव लाइब्रेरी',
  categories: 'श्रेणियाँ',
  all: 'सभी',
  search: 'ध्वनियाँ खोजें',
  clear: 'साफ़ करें',
  count: '{count, plural, one {# ध्वनि} other {# ध्वनियाँ}}',
  empty: 'कोई ध्वनि मेल नहीं खाती',
  play: '{name} चलाएँ',
  stop: '{name} रोकें',
  category_interface: 'इंटरफ़ेस',
  category_transitions: 'ट्रांज़िशन',
  category_nature: 'प्रकृति',
  category_objects: 'वस्तुएँ',
  category_people: 'लोग',
  category_music: 'संगीत',
  category_cartoon: 'कार्टून',
  category_ambience: 'परिवेशी ध्वनियाँ',
} satisfies Record<keyof typeof en, string>
