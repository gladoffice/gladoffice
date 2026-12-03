// SPDX-License-Identifier: Apache-2.0
// The table of workbook.json (docs/format/gladsheet.md), in a module of its own with no
// imports: the published JSON Schema (`schema.ts`) is made from it in the site build, which
// cannot load workspace packages.

/** the format's version: `schema` is the major, `minor` counts the additions within it */
export const GLADSHEET_SCHEMA = 1
export const GLADSHEET_MINOR = 1
/** the minor that added `info` (the common metadata): a writer writes it only with `info` */
export const INFO_MINOR = 1

/** the fields of workbook.json, in the order the writer emits them */
export const WORKBOOK_FIELDS = [
  'format',
  'schema',
  'minor',
  'name',
  'info',
  'workbookPart',
  'defaultStyle',
  'activeSheet',
  'extensions',
] as const
