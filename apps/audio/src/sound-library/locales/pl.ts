// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Kategorie',
  all: 'Wszystkie',
  search: 'Search sounds',
  clear: 'Wyczyść',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Odtwórz {name}',
  stop: 'Zatrzymaj {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Przyroda',
  category_objects: 'Przedmioty',
  category_people: 'Ludzie',
  category_music: 'Muzyka',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
