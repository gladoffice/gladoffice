// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAX_XML_PART_BYTES, PartTooLargeError } from '@gladoffice/platform/zip-parts'
import { importPptx } from '../src/import'

/** The fixture with one part declaring `size` inflated bytes in both of its headers. */
function declaring(name: string, size: number): Uint8Array {
  const bytes = new Uint8Array(readFileSync(new URL('./fixtures/group-tiff.pptx', import.meta.url)))
  const view = new DataView(bytes.buffer)
  let eocd = bytes.length - 22
  while (view.getUint32(eocd, true) !== 0x06054b50) eocd--
  let pos = view.getUint32(eocd + 16, true)
  for (let i = 0; i < view.getUint16(eocd + 10, true); i++) {
    const nameLength = view.getUint16(pos + 28, true)
    if (new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLength)) === name) {
      view.setUint32(pos + 24, size, true)
      view.setUint32(view.getUint32(pos + 42, true) + 22, size, true)
      return bytes
    }
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
  throw new Error(`no part ${name}`)
}

describe('XML part limit', () => {
  it('a pptx with an oversized XML part is refused before import', async () => {
    await expect(
      importPptx(declaring('ppt/slides/slide1.xml', MAX_XML_PART_BYTES + 1)),
    ).rejects.toBeInstanceOf(PartTooLargeError)
  })
})
