// SPDX-License-Identifier: Apache-2.0
// The CLI's EPUB reader against zip bombs and huge XML (security review 2026-11-13).
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { openEpub } from '../src/formats/epub'

const CONTAINER =
  '<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="book.opf"/></rootfiles></container>'

describe('EPUB limits', () => {
  it('an EPUB whose package document is over 16 MB, or whose entries lie about their size, is refused', async () => {
    // a 20 MB package document (about 20 KB zipped): the reader's XML tree took over 2 GB at 65 MB
    const big = zipSync({
      'META-INF/container.xml': strToU8(CONTAINER),
      'book.opf': strToU8(`<package>${'<x/>'.repeat(5 * 1024 * 1024)}</package>`),
    })
    await expect(openEpub(big)).rejects.toThrow(/too large/)
    // a chapter of 16 MB declaring 64 bytes
    const liar = zipSync({
      'META-INF/container.xml': strToU8(CONTAINER),
      'book.opf': strToU8('<package/>'),
      'c.xhtml': new Uint8Array(16 * 1024 * 1024),
    })
    const view = new DataView(liar.buffer)
    for (let at = 0; at + 4 <= liar.length; at++) {
      const name = (o: number) => new TextDecoder().decode(liar.subarray(o, o + 7)) === 'c.xhtml'
      if (view.getUint32(at, true) === 0x04034b50 && name(at + 30))
        view.setUint32(at + 22, 64, true)
      if (view.getUint32(at, true) === 0x02014b50 && name(at + 46))
        view.setUint32(at + 24, 64, true)
    }
    await expect(openEpub(liar)).rejects.toThrow(/zip rejected|not an EPUB/)
  })
})
