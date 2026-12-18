// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Opdrachten zoeken',
  placeholder: 'Opdrachten zoeken',
  results: 'Opdrachten',
  noResults: 'Geen resultaten',
  resultCount: '{count, plural, one {# resultaat} other {# resultaten}}',
  shortcut: 'Sneltoets: {key}',
  contextMenu: 'In het rechtermuisknopmenu',
  unavailable: 'Hier nu niet beschikbaar',
  runCommand: 'Opdracht uitvoeren',
  quickAccess: 'Snelle toegang',
  saveAsType: 'Opslaan als {format}',
  topBar: 'Bovenbalk',
} satisfies Record<keyof typeof en, string>
