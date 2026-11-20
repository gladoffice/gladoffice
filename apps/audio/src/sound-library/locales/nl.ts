// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Geluidseffectenbibliotheek',
  categories: 'Categorieën',
  all: 'Alles',
  search: 'Geluiden zoeken',
  clear: 'Wissen',
  count: '{count, plural, one {# geluid} other {# geluiden}}',
  empty: 'Geen geluiden gevonden',
  play: '{name} afspelen',
  stop: '{name} stoppen',
  category_interface: 'Interface',
  category_transitions: 'Overgangen',
  category_nature: 'Natuur',
  category_objects: 'Voorwerpen',
  category_people: 'Mensen',
  category_music: 'Muziek',
  category_cartoon: 'Tekenfilm',
  category_ambience: 'Omgevingsgeluid',
} satisfies Record<keyof typeof en, string>
