// SPDX-License-Identifier: Apache-2.0
// The `info` block of a strict envelope (`.gladdoc`'s document.json, `.gladsheet`'s
// workbook.json): the common metadata (docs/format/README.md, Common metadata) read by the one
// shared reader, with the strict formats' rule for keys it does not know.
import { METADATA_FIELDS, readMetadata, type Metadata } from './metadata'
import { isObj } from './text'

/**
 * The metadata of an envelope's `info` (undefined when it has none). A malformed value is
 * refused with its path (`info.authors[0].role is not valid`), and so is a key the common
 * metadata does not have (in the block or in an author), unless the file is of a newer minor
 * (`newer`): then it is ignored.
 */
export function readInfoBlock(
  raw: unknown,
  newer: boolean,
  fail: (message: string) => never,
): Metadata | undefined {
  if (raw === undefined) return undefined
  if (!isObj(raw)) return fail('info is not an object')
  if (!newer)
    for (const key of Object.keys(raw))
      if (!(METADATA_FIELDS as readonly string[]).includes(key)) fail(`unknown field "info.${key}"`)
  return readMetadata(raw, (path, unknown) => {
    if (!(newer && unknown)) fail(`info${path ? '.' + path : ''} is not valid`)
  })
}
