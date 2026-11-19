// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Biblioteca de efeitos sonoros',
  categories: 'Categorias',
  all: 'Todos',
  search: 'Pesquisar sons',
  clear: 'Limpar',
  count: '{count, plural, one {# som} many {# sons} other {# sons}}',
  empty: 'Nenhum som corresponde',
  play: 'Reproduzir {name}',
  stop: 'Parar {name}',
  category_interface: 'Interface',
  category_transitions: 'Transições',
  category_nature: 'Natureza',
  category_objects: 'Objetos',
  category_people: 'Pessoas',
  category_music: 'Música',
  category_cartoon: 'Desenho animado',
  category_ambience: 'Ambience',
} satisfies Record<keyof typeof en, string>
