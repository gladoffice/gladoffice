// SPDX-License-Identifier: Apache-2.0
// The package parts a reader opens by a fixed name rather than through a relationship: every
// Office file's first two, then those of Sheets' reader and save planner
// (docs/spec/editors/spreadsheet.md, Part names in any letter case).
// Shared by the cheap check before an open (part-case-check.ts) and the renames (part-case.ts).

/**
 * Fixed name → the relationship type (its last path segment) that names the part, or
 * null for a part no relationship names. An entry differing from a fixed name only in
 * letter case takes that name when no relationship names it, or when one of that type does.
 */
export const FIXED_PARTS: ReadonlyMap<string, string | null> = new Map([
  ['[Content_Types].xml', null],
  ['_rels/.rels', null],
  ['xl/_rels/workbook.xml.rels', null],
  ['xl/workbook.xml', 'officeDocument'],
  ['xl/styles.xml', 'styles'],
  ['xl/sharedStrings.xml', 'sharedStrings'],
  ['xl/theme/theme1.xml', 'theme'],
])
