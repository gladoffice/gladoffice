// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Kategorie',
  all: 'Vše',
  search: 'Search sounds',
  clear: 'Vymazat',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Přehrát {name}',
  stop: 'Zastavit {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Příroda',
  category_objects: 'Předměty',
  category_people: 'Lidé',
  category_music: 'Hudba',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
