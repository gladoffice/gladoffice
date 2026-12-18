// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Cerca comandi',
  placeholder: 'Cerca comandi',
  results: 'Comandi',
  noResults: 'Nessun risultato',
  resultCount: '{count, plural, one {# risultato} many {# risultati} other {# risultati}}',
  shortcut: 'Scorciatoia: {key}',
  contextMenu: 'Nel menu del tasto destro',
  unavailable: 'Non disponibile qui al momento',
  runCommand: 'Esegui comando',
  quickAccess: 'Accesso rapido',
  saveAsType: 'Salva come {format}',
  topBar: 'Barra superiore',
} satisfies Record<keyof typeof en, string>
