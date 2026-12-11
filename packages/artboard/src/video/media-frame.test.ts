// SPDX-License-Identifier: Apache-2.0
// Framing a clip (docs/spec/video.md, 11, Framing a clip): one rule for every renderer.
import { describe, expect, it } from 'vitest'
import { NEUTRAL_FILTERS } from '../types'
import { mediaFrameCss, sanitizeMediaFrame } from './media-frame'
import { createDocument } from '../utils/factory'
import { createMedia } from '../media/media'
import { readGlad, writeGlad } from '../export/glad-package'

describe('framing a clip', () => {
  it("a clip's fit, crop and filters become one CSS rule", () => {
    expect(mediaFrameCss({})).toBe('object-fit:contain')
    expect(
      mediaFrameCss({
        fit: 'cover',
        cropScale: 1.5,
        cropX: 0,
        cropY: 1,
        filters: { ...NEUTRAL_FILTERS, blur: 20, brightness: 70 },
      }),
    ).toBe(
      'object-fit:cover;object-position:0% 100%;transform:scale(1.5);transform-origin:0% 100%;filter:brightness(70%) blur(20px)',
    )
  })

  it("the reader keeps a video's framing only in range", () => {
    const el = {
      cropScale: 0.5,
      cropX: 0.25,
      cropY: 7,
      filters: { blur: 12, brightness: 'x' },
    } as Record<string, unknown>
    sanitizeMediaFrame(el)
    expect(el).toEqual({ cropX: 0.25, filters: { ...NEUTRAL_FILTERS, blur: 12 } })
    const none = { filters: { ...NEUTRAL_FILTERS } } as Record<string, unknown>
    sanitizeMediaFrame(none)
    expect(none).toEqual({})
  })

  it("a video's framing is a known field of the .glad and reads back", async () => {
    const doc = createDocument({ width: 800, height: 600 })
    doc.pages[0]!.elements.push({
      ...createMedia({ kind: 'video', src: 'data:video/mp4;base64,AA', mimeType: 'video/mp4' }),
      id: 'v',
      fit: 'cover',
      cropScale: 1.2,
      cropX: 0.25,
      filters: { ...NEUTRAL_FILTERS, blur: 20 },
    })
    const unknown: string[] = []
    const back = await readGlad(await writeGlad(doc), { unknown })
    expect(unknown).toEqual([])
    expect(back.pages[0]!.elements[0]).toMatchObject({
      fit: 'cover',
      cropScale: 1.2,
      cropX: 0.25,
      filters: { blur: 20 },
    })
  })
})
