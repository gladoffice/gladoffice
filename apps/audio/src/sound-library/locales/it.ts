// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Libreria di effetti sonori',
  categories: 'Categorie',
  all: 'Tutti',
  search: 'Cerca suoni',
  clear: 'Cancella',
  count: '{count, plural, one {# suono} many {# suoni} other {# suoni}}',
  empty: 'Nessun suono corrisponde',
  play: 'Riproduci {name}',
  stop: 'Ferma {name}',
  category_interface: 'Interfaccia',
  category_transitions: 'Transizioni',
  category_nature: 'Natura',
  category_objects: 'Oggetti',
  category_people: 'Persone',
  category_music: 'Musica',
  category_cartoon: 'Cartoni animati',
  category_ambience: 'Ambiente',
} satisfies Record<keyof typeof en, string>
