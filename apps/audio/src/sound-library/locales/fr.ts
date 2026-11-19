// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Bibliothèque d’effets sonores',
  categories: 'Catégories',
  all: 'Tous',
  search: 'Rechercher des sons',
  clear: 'Effacer',
  count: '{count, plural, one {# son} many {# sons} other {# sons}}',
  empty: 'Aucun son ne correspond',
  play: 'Lire {name}',
  stop: 'Arrêter {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Nature',
  category_objects: 'Objets',
  category_people: 'Personnes',
  category_music: 'Musique',
  category_cartoon: 'Dessin animé',
  category_ambience: 'Ambience',
} satisfies Record<keyof typeof en, string>
