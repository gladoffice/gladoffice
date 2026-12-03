// SPDX-License-Identifier: Apache-2.0
// The tables of document.json (docs/format/gladdoc.md), in a module of their own with no
// imports: the published JSON Schema (`schema.ts`) is made from them in the site build, which
// cannot load workspace packages.

/** the format's version: `schema` is the major, `minor` counts the additions within it */
export const GLADDOC_SCHEMA = 1
export const GLADDOC_MINOR = 1
/** the minor that added `info` (the common metadata): a writer writes it only with `info` */
export const INFO_MINOR = 1

/** the fields of document.json, in the order the writer emits them */
export const DOCUMENT_FIELDS = [
  'format',
  'schema',
  'minor',
  'name',
  'info',
  'wrap',
  'parts',
  'relTypes',
  'extensions',
] as const
/** the fields of an entry of `parts` */
export const PART_FIELDS = [
  'part',
  'kind',
  'file',
  'dir',
  'entities',
  'root',
  'absent',
  'rule',
] as const
/** the kinds of an entry of `parts`, with the fields each one must have */
export const PART_KINDS = {
  text: ['file', 'root'],
  set: ['dir', 'root'],
  xml: ['file'],
  derived: ['rule', 'root'],
} as const
export const PART_RULES = ['commentsExtended'] as const
