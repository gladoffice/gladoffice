// SPDX-License-Identifier: Apache-2.0
/** A zip written a step at a time (docs/spec/viewers.md, Archive), loaded on the first save. */
import { Zip, ZipDeflate } from 'fflate'
import { concat } from '@gladoffice/platform/png'

/** bytes deflated between two yields */
const STEP = 0x10000

export function* packZip(
  files: Map<string, { bytes: Uint8Array; mtime?: Date }>,
): Generator<void, Uint8Array> {
  const parts: Uint8Array[] = []
  const zip = new Zip((error, part) => {
    if (error) throw error
    parts.push(part)
  })
  for (const [path, { bytes, mtime }] of files) {
    // folders too: a stored entry's length cannot follow its data, which some readers refuse
    const entry = new ZipDeflate(path, { level: 6 })
    if (mtime) entry.mtime = mtime
    zip.add(entry)
    for (let from = 0; ; from += STEP) {
      const last = from + STEP >= bytes.length
      entry.push(bytes.subarray(from, from + STEP), last)
      yield
      if (last) break
    }
  }
  zip.end()
  return concat(parts)
}
