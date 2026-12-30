// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Items in het archief',
  filter: 'Filteren',
  extract: 'Uitpakken',
  extractAll: 'Alles uitpakken',
  name: 'Naam',
  size: 'Grootte',
  packed: 'Ingepakt',
  modified: 'Gewijzigd',
  empty: 'Dit archief is leeg.',
  noMatch: 'Geen overeenkomende items.',
  tooLarge: 'Te groot om uit te pakken',
  unpacking: 'Unpacking {name}…',
  extracting: '{done} van {total} uitpakken…',
  extracted: '{count, plural, one {# bestand uitgepakt.} other {# bestanden uitgepakt.}}',
  encrypted: 'Dit archief is versleuteld en kan niet worden geopend.',
  rar: 'RAR-archieven worden niet ondersteund.',
  unknown: 'Dit bestand is geen archief dat GladOffice kan lezen.',
  corrupt: 'Het archief is beschadigd en kan niet worden gelezen.',
  method: 'Dit item is gecomprimeerd op een manier die GladOffice niet kan uitpakken.',
  tooLargeEntry: 'Dit item is te groot om uit te pakken.',
  tooLargeArchive: 'Dit archief is te groot om te openen.',
  skipped:
    '{count, plural, one {# item kon niet worden uitgepakt en is overgeslagen:} other {# items konden niet worden uitgepakt en zijn overgeslagen:}} {names}',
} satisfies Record<keyof typeof en, string>
