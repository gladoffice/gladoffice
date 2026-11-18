// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Kategori',
  all: 'Semua',
  search: 'Search sounds',
  clear: 'Kosongkan',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Mainkan {name}',
  stop: 'Hentikan {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Alam',
  category_objects: 'Benda',
  category_people: 'Orang',
  category_music: 'Muzik',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
