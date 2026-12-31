// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Položky archivu',
  filter: 'Filtrovat',
  extract: 'Rozbalit',
  extractAll: 'Rozbalit vše',
  name: 'Název',
  size: 'Velikost',
  packed: 'Zabaleno',
  modified: 'Změněno',
  empty: 'Tento archiv je prázdný.',
  noMatch: 'Žádné položky neodpovídají.',
  tooLarge: 'Příliš velké k rozbalení',
  unpacking: 'Rozbalování {name}…',
  extracting: 'Rozbalování {done} z {total}…',
  extracted:
    '{count, plural, one {Rozbalen # soubor.} few {Rozbaleny # soubory.} many {Rozbaleno # souboru.} other {Rozbaleno # souborů.}}',
  encrypted: 'Tento archiv je šifrovaný a nelze jej otevřít.',
  rar: 'Archivy RAR nejsou podporovány.',
  unknown: 'Tento soubor není archiv, který GladOffice dokáže přečíst.',
  corrupt: 'Archiv je poškozený a nelze jej přečíst.',
  method: 'Tato položka je zkomprimována způsobem, který GladOffice nedokáže rozbalit.',
  tooLargeEntry: 'Tato položka je příliš velká k rozbalení.',
  tooLargeArchive: 'Tento archiv je příliš velký k otevření.',
  skipped:
    '{count, plural, one {# položku se nepodařilo rozbalit a byla vynechána:} few {# položky se nepodařilo rozbalit a byly vynechány:} many {# položky se nepodařilo rozbalit a bylo vynecháno:} other {# položek se nepodařilo rozbalit a bylo vynecháno:}} {names}',
} satisfies Record<keyof typeof en, string>
