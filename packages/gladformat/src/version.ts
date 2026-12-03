// SPDX-License-Identifier: Apache-2.0
// The forward-compatibility rule the git-friendly formats share (docs/format/README.md,
// Versions and extensions): an envelope's `schema` is the major version and its optional
// `minor` counts the additions within it. A higher major is refused, a higher minor opens with
// the envelope fields the reader does not know ignored and the file read-only (it is never
// saved back over, so what the reader ignored is never lost), and at the reader's own minor or
// lower an unknown field is still an error.
import { NewerFormatError } from '@gladoffice/platform/newer-format'

/** the version a reader has */
export interface FormatVersion {
  schema: number
  minor: number
}

/**
 * Check an envelope's `schema` and `minor` against the reader's version. A higher major
 * throws `NewerFormatError` with `mine.format`, the error every format gives for it, which
 * the shell words once (@gladoffice/platform/newer-format); `fail` throws the format's own
 * error for the rest. Returns whether the file is of a newer minor: the caller then skips its
 * unknown-field errors.
 */
export function readVersion(
  v: Record<string, unknown>,
  mine: FormatVersion & { format: string },
  fail: (code: 'field' | 'schema', message: string) => never,
): boolean {
  if (typeof v.schema !== 'number' || !Number.isInteger(v.schema))
    fail('field', 'schema is not a number')
  const schema = v.schema as number
  if (schema > mine.schema)
    throw new NewerFormatError({ format: mine.format, fileSchema: schema, appSchema: mine.schema })
  if (schema !== mine.schema) fail('schema', `schema is not ${mine.schema}`)
  if (v.minor !== undefined && (!Number.isInteger(v.minor) || (v.minor as number) < 0))
    fail('field', 'minor is not a whole number of 0 or more')
  return ((v.minor as number | undefined) ?? 0) > mine.minor
}

/** What a file of a newer minor says when it opens (the codecs' `newer-minor` warning). */
export const newerMinorNotice = (minor: number, mine: FormatVersion): string =>
  `made by a newer GladOffice (schema ${mine.schema}, minor ${minor}; this version reads minor ${mine.minor}): ` +
  'fields it does not know are ignored, so the file opens read-only: use Save As for a copy'
