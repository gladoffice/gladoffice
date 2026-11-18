// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Kategorien',
  all: 'Alle',
  search: 'Search sounds',
  clear: 'Zurücksetzen',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: '{name} abspielen',
  stop: '{name} stoppen',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Natur',
  category_objects: 'Objekte',
  category_people: 'Personen',
  category_music: 'Musik',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
