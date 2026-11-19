// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Biblioteca de efectos de sonido',
  categories: 'Categorías',
  all: 'Todo',
  search: 'Buscar sonidos',
  clear: 'Borrar',
  count: '{count, plural, one {# sonido} many {# sonidos} other {# sonidos}}',
  empty: 'Ningún sonido coincide',
  play: 'Reproducir {name}',
  stop: 'Detener {name}',
  category_interface: 'Interfaz',
  category_transitions: 'Transiciones',
  category_nature: 'Naturaleza',
  category_objects: 'Objetos',
  category_people: 'Personas',
  category_music: 'Música',
  category_cartoon: 'Dibujos animados',
  category_ambience: 'Ambience',
} satisfies Record<keyof typeof en, string>
