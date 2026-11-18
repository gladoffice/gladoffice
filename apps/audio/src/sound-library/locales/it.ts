// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Categorie',
  all: 'Tutti',
  search: 'Search sounds',
  clear: 'Cancella',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Riproduci {name}',
  stop: 'Ferma {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Natura',
  category_objects: 'Oggetti',
  category_people: 'Persone',
  category_music: 'Musica',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
