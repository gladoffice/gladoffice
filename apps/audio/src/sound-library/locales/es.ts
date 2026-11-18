// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Categorías',
  all: 'Todo',
  search: 'Search sounds',
  clear: 'Borrar',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Reproducir {name}',
  stop: 'Detener {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Naturaleza',
  category_objects: 'Objetos',
  category_people: 'Personas',
  category_music: 'Música',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
