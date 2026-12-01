// SPDX-License-Identifier: Apache-2.0
// The digest of what a document holds, the same as the desktop app's git layer computes
// (docs/spec/git-folder.md, Code; the native test `the_digests_are_the_shells`).
import { expect, it } from 'vitest'
import { documentDigest, gitBlobId } from '../src/git-digest'

const bytes = (text: string) => new TextEncoder().encode(text)

it("a document's digest is git's blob id of a file, or of a folder's name and id lines", async () => {
  // `printf hello | git hash-object --stdin`
  expect(await gitBlobId(bytes('hello'))).toBe('b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0')
  expect(await documentDigest(new Map([['', bytes('hello')]]))).toBe(
    'b6fc4c620b67d95f953a5c1c1230aaab5db5a1b0',
  )
  // the lines "a\t<id of A>\nb\t<id of B>\n", in byte order whatever the map's order
  const folder = new Map([
    ['b', bytes('B')],
    ['a', bytes('A')],
  ])
  expect(await documentDigest(folder)).toBe('f36623b644ecfe6ffaedeb208006666e844de857')
})
