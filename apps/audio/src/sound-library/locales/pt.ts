// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Sound effects library',
  categories: 'Categorias',
  all: 'Todos',
  search: 'Search sounds',
  clear: 'Limpar',
  count: '{count, plural, one {# sound} other {# sounds}}',
  empty: 'No sounds match',
  play: 'Reproduzir {name}',
  stop: 'Parar {name}',
  category_interface: 'Interface',
  category_transitions: 'Transitions',
  category_nature: 'Natureza',
  category_objects: 'Objetos',
  category_people: 'Pessoas',
  category_music: 'Música',
  category_cartoon: 'Cartoon',
} satisfies Record<keyof typeof en, string>
