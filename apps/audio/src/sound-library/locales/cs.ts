// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Knihovna zvukových efektů',
  categories: 'Kategorie',
  all: 'Vše',
  search: 'Hledat zvuky',
  clear: 'Vymazat',
  count: '{count, plural, one {# zvuk} few {# zvuky} many {# zvuku} other {# zvuků}}',
  empty: 'Žádné zvuky neodpovídají',
  play: 'Přehrát {name}',
  stop: 'Zastavit {name}',
  category_interface: 'Rozhraní',
  category_transitions: 'Přechody',
  category_nature: 'Příroda',
  category_objects: 'Předměty',
  category_people: 'Lidé',
  category_music: 'Hudba',
  category_cartoon: 'Kreslený film',
  category_ambience: 'Ruchy prostředí',
} satisfies Record<keyof typeof en, string>
