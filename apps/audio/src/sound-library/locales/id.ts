// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Kategori',
  all: 'Semua',
  search: 'Search sounds',
  clear: 'Hapus',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Putar {name}',
  stop: 'Hentikan {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Alam',
  category_objects: 'Benda',
  category_people: 'Orang',
  category_music: 'Musik',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
