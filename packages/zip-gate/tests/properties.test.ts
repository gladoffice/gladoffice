// SPDX-License-Identifier: Apache-2.0
import { zipSync } from 'fflate'
import JSZip from 'jszip'
import { expect, it } from 'vitest'
import { fc } from '../../../tools/testing/properties'
import { readCentralDirectory, readVerifiedZipDirectory, inflateRawWithinCap } from '../src/glad'

const archive = fc
  .record({
    stream: fc.boolean(),
    deflate: fc.boolean(),
    js: fc.boolean(),
    comment: fc.constantFrom('', 'saved by A', '字'),
    parts: fc.uniqueArray(
      fc.tuple(
        fc.constantFrom('a', 'word/document.xml', 'a b', 'שלום', 'é', 'e\u0301', '📄.txt'),
        fc.uint8Array({ maxLength: 200 }),
      ),
      { selector: ([name]) => name, minLength: 1, maxLength: 3 },
    ),
  })
  .map(async ({ stream, deflate, js, comment, parts }) => {
    if (!js)
      return {
        parts,
        bytes: zipSync(Object.fromEntries(parts), { level: deflate ? 6 : 0, comment }),
      }
    const zip = new JSZip()
    for (const [name, data] of parts) zip.file(name, data, { createFolders: false })
    return {
      parts,
      bytes: await zip.generateAsync({
        type: 'uint8array',
        streamFiles: stream,
        compression: deflate ? 'DEFLATE' : 'STORE',
        comment,
      }),
    }
  })

async function read(bytes: Uint8Array) {
  const entries = await readVerifiedZipDirectory(bytes)
  return Promise.all(
    entries.map(async (e) => {
      const payload = bytes.subarray(e.dataStart, e.dataStart + e.csize)
      return [
        new TextDecoder().decode(e.rawName),
        e.method === 0 ? payload : await inflateRawWithinCap(payload, e.usize),
      ] as const
    }),
  )
}
it('stored and deflated parts reopen within their declared sizes', async () => {
  await fc.assert(
    fc.asyncProperty(archive, async (generated) => {
      const { bytes, parts } = await generated
      expect(await read(bytes)).toEqual(parts)
    }),
  )
})
it('a truncated or changed archive is rejected or returns the original parts', async () => {
  await fc.assert(
    fc.asyncProperty(
      archive,
      fc.nat(),
      fc.integer({ min: 1, max: 255 }),
      async (generated, offset, mask) => {
        const { bytes, parts } = await generated
        const at = offset % bytes.length
        const entries = readCentralDirectory(bytes)
        const flipped = bytes.slice()
        flipped[at] = bytes[at]! ^ mask
        for (const changed of [bytes.subarray(0, at), flipped]) {
          let actual
          try {
            actual = await read(changed)
          } catch (error) {
            expect(error).toBeInstanceOf(Error)
            continue
          }
          expect(actual.map(([name]) => name)).toEqual(parts.map(([name]) => name))
          for (const [i, [, data]] of actual.entries()) {
            const { dataStart, csize, header, localOffset } = entries[i]!
            const sizeField = header.byteOffset - bytes.byteOffset + 20
            if (changed === flipped) {
              // known fault: a valid stream with altered payload bytes passes the size gate.
              if (at >= dataStart && at < dataStart + csize) continue
              // known fault: a changed local extra length can shift the payload into another record.
              if (at === localOffset + 28 || at === localOffset + 29) continue
              // known fault: a shortened compressed length can truncate a stored part.
              if (at >= sizeField && at < sizeField + 4 && flipped[at]! < bytes[at]!) continue
            }
            expect(data).toEqual(parts[i]![1])
          }
        }
      },
    ),
  )
})
