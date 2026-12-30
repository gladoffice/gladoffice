// SPDX-License-Identifier: Apache-2.0
import { readFileSync } from 'node:fs'
import { strToU8, unzipSync, zipSync } from 'fflate'
import { expect, it } from 'vitest'
import { openPptx, savePptx } from '../../src/index'

it.each([
  ['bytes', (b: Uint8Array) => b],
  ['a Buffer', (b: Uint8Array) => Buffer.from(b)],
])(
  'a picture of a package given as %s is a view of the file, and saves as it was',
  async (_, as) => {
    const files = unzipSync(
      readFileSync(new URL('../fixtures/01_standard_business.pptx', import.meta.url)),
    )
    const picture = new Uint8Array(100_000).map((_v, i) => i % 251)
    const packed = strToU8('<svg/>'.repeat(1000))
    const file = as(
      zipSync({
        ...files,
        'ppt/media/image9.png': [picture, { level: 0 }],
        'ppt/media/image9.svg': packed,
      }),
    )
    const opened = await openPptx(file)
    const held = opened.archive.readBytes('ppt/media/image9.png')!
    expect(held.buffer).toBe(file.buffer)
    expect(held.constructor).toBe(Uint8Array)
    expect(opened.archive.readBytes('ppt/media/image9.svg')).toEqual(packed)
    const saved = unzipSync(await savePptx(opened))
    expect(saved['ppt/media/image9.png']).toEqual(picture)
    expect(saved['ppt/media/image9.svg']).toEqual(packed)
  },
)
