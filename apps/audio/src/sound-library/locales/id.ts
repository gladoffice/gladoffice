// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Pustaka efek suara',
  categories: 'Kategori',
  all: 'Semua',
  search: 'Cari suara',
  clear: 'Hapus',
  count: '{count, plural, other {# suara}}',
  empty: 'Tidak ada suara yang cocok',
  play: 'Putar {name}',
  stop: 'Hentikan {name}',
  category_interface: 'Antarmuka',
  category_transitions: 'Transisi',
  category_nature: 'Alam',
  category_objects: 'Benda',
  category_people: 'Orang',
  category_music: 'Musik',
  category_cartoon: 'Kartun',
  category_ambience: 'Ambience',
} satisfies Record<keyof typeof en, string>
