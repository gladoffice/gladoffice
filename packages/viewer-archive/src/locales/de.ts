// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Archiveinträge',
  filter: 'Filtern',
  extract: 'Extrahieren',
  extractAll: 'Alle extrahieren',
  name: 'Name',
  size: 'Größe',
  packed: 'Gepackt',
  modified: 'Geändert',
  empty: 'Dieses Archiv ist leer.',
  noMatch: 'Keine passenden Einträge.',
  tooLarge: 'Zu groß zum Entpacken',
  unpacking: '{name} wird entpackt…',
  extracting: '{done} von {total} werden extrahiert…',
  extracted: '{count, plural, one {# Datei extrahiert.} other {# Dateien extrahiert.}}',
  encrypted: 'Dieses Archiv ist verschlüsselt und kann nicht geöffnet werden.',
  rar: 'RAR-Archive werden nicht unterstützt.',
  unknown: 'Diese Datei ist kein Archiv, das GladOffice lesen kann.',
  corrupt: 'Das Archiv ist beschädigt und kann nicht gelesen werden.',
  method: 'Dieser Eintrag ist auf eine Weise komprimiert, die GladOffice nicht entpacken kann.',
  tooLargeEntry: 'Dieser Eintrag ist zu groß zum Entpacken.',
  tooLargeArchive: 'Dieses Archiv ist zu groß zum Öffnen.',
  skipped:
    '{count, plural, one {# Eintrag konnte nicht extrahiert werden und wurde ausgelassen:} other {# Einträge konnten nicht extrahiert werden und wurden ausgelassen:}} {names}',
} satisfies Record<keyof typeof en, string>
