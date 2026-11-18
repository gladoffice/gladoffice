// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'श्रेणियाँ',
  all: 'सभी',
  search: 'Search sounds',
  clear: 'साफ़ करें',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: '{name} चलाएँ',
  stop: '{name} रोकें',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'प्रकृति',
  category_objects: 'वस्तुएँ',
  category_people: 'लोग',
  category_music: 'संगीत',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
