// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { MAX_XML_PART_BYTES, PartTooLargeError } from '@gladoffice/platform/zip-parts'
import { importMusicXml } from '../src/interchange/musicxml'

const FIXTURE = new URL('./fixtures/musicxml/openscore/lc6019054.mxl', import.meta.url)

/** The fixture with its score part declaring `size` inflated bytes in both headers. */
function declaring(size: number): Uint8Array {
  const bytes = new Uint8Array(readFileSync(FIXTURE))
  const view = new DataView(bytes.buffer)
  let eocd = bytes.length - 22
  while (view.getUint32(eocd, true) !== 0x06054b50) eocd--
  let pos = view.getUint32(eocd + 16, true)
  for (let i = 0; i < view.getUint16(eocd + 10, true); i++) {
    const nameLength = view.getUint16(pos + 28, true)
    if (new TextDecoder().decode(bytes.subarray(pos + 46, pos + 46 + nameLength)) === 'score.xml') {
      view.setUint32(pos + 24, size, true)
      view.setUint32(view.getUint32(pos + 42, true) + 22, size, true)
    }
    pos += 46 + nameLength + view.getUint16(pos + 30, true) + view.getUint16(pos + 32, true)
  }
  return bytes
}

describe('MusicXML part limit', () => {
  it('an mxl with an oversized XML part is refused', async () => {
    await expect(importMusicXml(declaring(MAX_XML_PART_BYTES + 1))).rejects.toBeInstanceOf(
      PartTooLargeError,
    )
    // the same file as it is opens
    expect(
      (await importMusicXml(new Uint8Array(readFileSync(FIXTURE)))).doc.tracks.length,
    ).toBeGreaterThan(0)
  })
})
