// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  search: 'Befehle suchen',
  placeholder: 'Befehle suchen',
  results: 'Befehle',
  noResults: 'Keine Ergebnisse',
  resultCount: '{count, plural, one {# Ergebnis} other {# Ergebnisse}}',
  shortcut: 'Tastenkürzel: {key}',
  contextMenu: 'Im Rechtsklickmenü',
  unavailable: 'Hier gerade nicht verfügbar',
  runCommand: 'Befehl ausführen',
  quickAccess: 'Schnellzugriff',
  saveAsType: 'Als {format} speichern',
  topBar: 'Obere Leiste',
} satisfies Record<keyof typeof en, string>
