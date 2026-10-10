// SPDX-License-Identifier: Apache-2.0
// Remove Background in PowerPoint files (docs/spec/editors.md, Remove Background): the
// cut-out picture is a transparent PNG and saves as one.
import { zlibSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { createDocument, createImage, type ImageElement } from '@gladoffice/artboard/model'
import { exportPptx, importPptx } from '../src/index'

/** a 2 × 2 RGBA PNG: one opaque red pixel, three transparent */
function png(): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const crc = (b: Uint8Array) => {
    let c = 0xffffffff
    for (const v of b) c = crcTable[(c ^ v) & 0xff]! ^ (c >>> 8)
    return (c ^ 0xffffffff) >>> 0
  }
  const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]
  const chunk = (type: string, data: number[] | Uint8Array) => {
    const body = new Uint8Array([...[...type].map((c) => c.charCodeAt(0)), ...data])
    return [...u32(data.length), ...body, ...u32(crc(body))]
  }
  const raw = [0, 255, 0, 0, 255, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  return new Uint8Array([
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...chunk('IHDR', [...u32(2), ...u32(2), 8, 6, 0, 0, 0]),
    ...chunk('IDAT', zlibSync(new Uint8Array(raw))),
    ...chunk('IEND', []),
  ])
}

describe('Remove Background', () => {
  it('a cut-out picture saves as its transparent PNG', async () => {
    const src = `data:image/png;base64,${Buffer.from(png()).toString('base64')}`
    const doc = createDocument({ width: 1920, height: 1080, name: 'Cutout' })
    doc.pages[0]!.elements.push(createImage({ src, x: 10, y: 10, width: 200, height: 200 }))
    const { bytes } = await exportPptx(doc)
    const { doc: back } = await importPptx(bytes)
    const pic = back.pages[0]!.elements.find((e) => e.type === 'image') as ImageElement
    expect(pic.src).toBe(src)
  })
})
