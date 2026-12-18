// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Hledat příkazy',
  placeholder: 'Hledat příkazy',
  results: 'Příkazy',
  noResults: 'Žádné výsledky',
  resultCount:
    '{count, plural, one {# výsledek} few {# výsledky} many {# výsledku} other {# výsledků}}',
  shortcut: 'Zkratka: {key}',
  contextMenu: 'V místní nabídce po kliknutí pravým tlačítkem',
  unavailable: 'Zde nyní není k dispozici',
  runCommand: 'Spustit příkaz',
  quickAccess: 'Rychlý přístup',
  saveAsType: 'Uložit jako {format}',
  topBar: 'Horní lišta',
} satisfies Record<keyof typeof en, string>
