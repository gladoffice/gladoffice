// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Cerca comandi',
  placeholder: 'Cerca comandi',
  results: 'Comandi',
  noResults: 'Nessun risultato',
  shortcut: 'Scorciatoia: {key}',
  contextMenu: 'Nel menu del tasto destro',
  unavailable: 'Non disponibile qui al momento',
  runCommand: 'Esegui comando',
  quickAccess: 'Accesso rapido',
  saveAsType: 'Save as {format}',
} satisfies Record<keyof typeof en, string>
