// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Catégories',
  all: 'Tous',
  search: 'Search sounds',
  clear: 'Effacer',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Lire {name}',
  stop: 'Arrêter {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Nature',
  category_objects: 'Objets',
  category_people: 'Personnes',
  category_music: 'Musique',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
