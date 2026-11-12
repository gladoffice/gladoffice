// SPDX-License-Identifier: Apache-2.0
import type { en } from './en'

export default {
  entries: 'Entri arkib',
  filter: 'Tapis',
  extract: 'Ekstrak',
  extractAll: 'Ekstrak semua',
  name: 'Nama',
  size: 'Saiz',
  packed: 'Dimampatkan',
  modified: 'Diubah suai',
  empty: 'Arkib ini kosong.',
  noMatch: 'Tiada entri yang sepadan.',
  tooLarge: 'Terlalu besar untuk diekstrak',
  extracting: 'Mengekstrak {done} daripada {total}…',
  extracted: '{count, plural, other {# fail diekstrak.}}',
  encrypted: 'Arkib ini disulitkan dan tidak dapat dibuka.',
  rar: 'Arkib RAR tidak disokong.',
  unknown: 'Fail ini bukan arkib yang boleh dibaca oleh GladOffice.',
  corrupt: 'Arkib rosak dan tidak dapat dibaca.',
  method: 'Entri ini dimampatkan dengan cara yang tidak dapat diekstrak oleh GladOffice.',
  tooLargeEntry: 'Entri ini terlalu besar untuk diekstrak.',
  tooLargeArchive: 'Arkib ini terlalu besar untuk dibuka.',
  skipped:
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
} satisfies Record<keyof typeof en, string>
