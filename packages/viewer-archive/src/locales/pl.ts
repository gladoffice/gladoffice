// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Elementy archiwum',
  filter: 'Filtruj',
  extract: 'Wyodrębnij',
  extractAll: 'Wyodrębnij wszystko',
  name: 'Nazwa',
  size: 'Rozmiar',
  packed: 'Po spakowaniu',
  modified: 'Zmodyfikowano',
  empty: 'To archiwum jest puste.',
  noMatch: 'Brak pasujących elementów.',
  tooLarge: 'Za duży do rozpakowania',
  unpacking: 'Rozpakowywanie {name}…',
  extracting: 'Wyodrębnianie: {done} z {total}…',
  extracted:
    '{count, plural, one {Wyodrębniono # plik.} few {Wyodrębniono # pliki.} many {Wyodrębniono # plików.} other {Wyodrębniono # pliku.}}',
  encrypted: 'To archiwum jest zaszyfrowane i nie można go otworzyć.',
  rar: 'Archiwa RAR nie są obsługiwane.',
  unknown: 'Ten plik nie jest archiwum, które GladOffice potrafi odczytać.',
  corrupt: 'Archiwum jest uszkodzone i nie można go odczytać.',
  method: 'Ten element jest skompresowany w sposób, którego GladOffice nie potrafi rozpakować.',
  tooLargeEntry: 'Ten element jest za duży, aby go rozpakować.',
  tooLargeArchive: 'To archiwum jest za duże, aby je otworzyć.',
  skipped:
    '{count, plural, one {Nie udało się wyodrębnić # elementu i został pominięty:} few {Nie udało się wyodrębnić # elementów i zostały pominięte:} many {Nie udało się wyodrębnić # elementów i zostały pominięte:} other {Nie udało się wyodrębnić # elementu i został pominięty:}} {names}',
} satisfies Record<keyof typeof en, string>
