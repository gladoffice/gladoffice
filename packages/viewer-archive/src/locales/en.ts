// SPDX-License-Identifier: Apache-2.0
// The Archive viewer's strings (docs/spec/viewers.md, Archive); English is the source and
// defines the key set.
export const en = {
  entries: 'Archive entries',
  filter: 'Filter',
  extract: 'Extract',
  extractAll: 'Extract all',
  name: 'Name',
  size: 'Size',
  packed: 'Packed',
  modified: 'Modified',
  empty: 'This archive is empty.',
  noMatch: 'No entries match.',
  tooLarge: 'Too large to unpack',
  unpacking: 'Unpacking {name}…',
  extracting: 'Extracting {done} of {total}…',
  extracted: '{count, plural, one {# file extracted.} other {# files extracted.}}',
  encrypted: 'This archive is encrypted and cannot be opened.',
  rar: 'RAR archives are not supported.',
  unknown: 'This file is not an archive GladOffice can read.',
  corrupt: 'The archive is damaged and cannot be read.',
  method: 'This entry is compressed in a way GladOffice cannot unpack.',
  tooLargeEntry: 'This entry is too large to unpack.',
  tooLargeArchive: 'This archive is too large to open.',
  skipped:
    '{count, plural, one {# entry could not be unpacked and was left out:} other {# entries could not be unpacked and were left out:}} {names}',
}
