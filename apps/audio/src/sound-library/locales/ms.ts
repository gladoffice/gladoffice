// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Pustaka kesan bunyi',
  categories: 'Kategori',
  all: 'Semua',
  search: 'Cari bunyi',
  clear: 'Kosongkan',
  count: '{count, plural, other {# bunyi}}',
  empty: 'Tiada bunyi yang sepadan',
  play: 'Mainkan {name}',
  stop: 'Hentikan {name}',
  category_interface: 'Antara muka',
  category_transitions: 'Peralihan',
  category_nature: 'Alam',
  category_objects: 'Benda',
  category_people: 'Orang',
  category_music: 'Muzik',
  category_cartoon: 'Kartun',
  category_ambience: 'Bunyi persekitaran',
} satisfies Record<keyof typeof en, string>
