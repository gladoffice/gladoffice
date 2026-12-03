// SPDX-License-Identifier: Apache-2.0
// Animated WebP is offered only where the browser writes WebP frames (docs/spec/editors/design-animation.md, Encoding).
import { describe, expect, it } from 'vitest'
import { canEncodeWebpFrames } from './webp-probe'

const WEBP = 'data:image/webp;base64,UklGR'
const PNG = 'data:image/png;base64,iVBOR'

describe('canEncodeWebpFrames', () => {
  it('WebP is offered only where the page canvas and the OffscreenCanvas both write WebP', async () => {
    // Chromium, Firefox
    expect(
      await canEncodeWebpFrames({ page: () => WEBP, offscreen: async () => 'image/webp' }),
    ).toBe(true)
    // Safari: a PNG when asked for WebP
    expect(await canEncodeWebpFrames({ page: () => PNG, offscreen: async () => 'image/png' })).toBe(
      false,
    )
    // WebKitGTK 2.52: OffscreenCanvas.convertToBlob('image/webp') returns a PNG
    expect(
      await canEncodeWebpFrames({ page: () => WEBP, offscreen: async () => 'image/png' }),
    ).toBe(false)
    // no OffscreenCanvas: the frames are drawn on the page canvas
    expect(await canEncodeWebpFrames({ page: () => WEBP })).toBe(true)
    // a canvas that throws
    expect(
      await canEncodeWebpFrames({
        page: () => {
          throw new Error('no canvas')
        },
      }),
    ).toBe(false)
  })
})
