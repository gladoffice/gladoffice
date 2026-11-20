// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  title: 'Biblioteka efektów dźwiękowych',
  categories: 'Kategorie',
  all: 'Wszystkie',
  search: 'Szukaj dźwięków',
  clear: 'Wyczyść',
  count: '{count, plural, one {# dźwięk} few {# dźwięki} many {# dźwięków} other {# dźwięku}}',
  empty: 'Brak pasujących dźwięków',
  play: 'Odtwórz {name}',
  stop: 'Zatrzymaj {name}',
  category_interface: 'Interfejs',
  category_transitions: 'Przejścia',
  category_nature: 'Przyroda',
  category_objects: 'Przedmioty',
  category_people: 'Ludzie',
  category_music: 'Muzyka',
  category_cartoon: 'Kreskówka',
  category_ambience: 'Tło dźwiękowe',
} satisfies Record<keyof typeof en, string>
