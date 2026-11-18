// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Categorieën',
  all: 'Alles',
  search: 'Search sounds',
  clear: 'Wissen',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: '{name} afspelen',
  stop: '{name} stoppen',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Natuur',
  category_objects: 'Voorwerpen',
  category_people: 'Mensen',
  category_music: 'Muziek',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
