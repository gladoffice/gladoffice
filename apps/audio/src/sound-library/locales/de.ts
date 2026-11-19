// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Soundeffekt-Bibliothek',
  categories: 'Kategorien',
  all: 'Alle',
  search: 'Sounds suchen',
  clear: 'Zurücksetzen',
  count: '{count, plural, one {# Sound} other {# Sounds}}',
  empty: 'Keine passenden Sounds',
  play: '{name} abspielen',
  stop: '{name} stoppen',
  category_interface: 'Benutzeroberfläche',
  category_transitions: 'Übergänge',
  category_nature: 'Natur',
  category_objects: 'Objekte',
  category_people: 'Personen',
  category_music: 'Musik',
  category_cartoon: 'Cartoon',
  category_ambience: 'Umgebungsgeräusche',
} satisfies Record<keyof typeof en, string>
