// SPDX-License-Identifier: Apache-2.0
// The forward-compatibility rule the git-friendly formats share (docs/format/README.md,
// Versions and extensions): an envelope's `schema` is the major version and its optional
// `minor` counts the additions within it. A higher major is refused, a higher minor opens with
// the envelope fields the reader does not know ignored and the file read-only (it is never
// saved back over, so what the reader ignored is never lost), and at the reader's own minor or
// lower an unknown field is still an error.

/** the version a reader has */
export interface FormatVersion {
  schema: number
  minor: number
}

/**
 * Check an envelope's `schema` and `minor` against the reader's version. `noun` is what the
 * file is called in the refusal ("document", "workbook"); `fail` throws the format's own error.
 * Returns whether the file is of a newer minor: the caller then skips its unknown-field errors.
 */
export function readVersion(
  v: Record<string, unknown>,
  mine: FormatVersion,
  noun: string,
  fail: (code: 'field' | 'schema', message: string) => never,
): boolean {
  if (typeof v.schema !== 'number' || !Number.isInteger(v.schema))
    fail('field', 'schema is not a number')
  const schema = v.schema as number
  if (schema > mine.schema)
    fail(
      'schema',
      `this ${noun} was made with a newer GladOffice (schema ${schema}; this version reads ${mine.schema})`,
    )
  if (schema !== mine.schema) fail('schema', `schema is not ${mine.schema}`)
  if (v.minor !== undefined && (!Number.isInteger(v.minor) || (v.minor as number) < 0))
    fail('field', 'minor is not a whole number of 0 or more')
  return ((v.minor as number | undefined) ?? 0) > mine.minor
}

/**
 * A name from a list GladOffice keeps adding to (a role, an effect, a transition, an easing, a
 * built-in sound, a shape, an instrument: docs/format/README.md, Names from a growing list). A
 * reader keeps one it does not know verbatim and writes it back; only what it shows degrades.
 */
export const CATALOG_NAME = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/
export const isCatalogName = (v: unknown): v is string =>
  typeof v === 'string' && CATALOG_NAME.test(v)

/** What a file of a newer minor says when it opens (the codecs' `newer-minor` warning). */
export const newerMinorNotice = (minor: number, mine: FormatVersion): string =>
  `made by a newer GladOffice (schema ${mine.schema}, minor ${minor}; this version reads minor ${mine.minor}): ` +
  'fields it does not know are ignored, so the file opens read-only: use Save As for a copy'
