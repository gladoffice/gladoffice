// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Szukaj poleceń',
  placeholder: 'Szukaj poleceń',
  results: 'Polecenia',
  noResults: 'Brak wyników',
  resultCount: '{count, plural, one {# wynik} few {# wyniki} many {# wyników} other {# wyniku}}',
  shortcut: 'Skrót: {key}',
  contextMenu: 'W menu kontekstowym (prawy przycisk myszy)',
  unavailable: 'Teraz niedostępne w tym miejscu',
  runCommand: 'Wykonaj polecenie',
  quickAccess: 'Szybki dostęp',
  saveAsType: 'Zapisz jako {format}',
  topBar: 'Górny pasek',
} satisfies Record<keyof typeof en, string>
