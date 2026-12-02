// SPDX-License-Identifier: Apache-2.0
// Whether this browser encodes the frames of an animated WebP (docs/spec/editors/design-animation.md,
// Encoding): the export asks the canvas it draws on for a still WebP of each frame, a page
// canvas or, in the worker, an OffscreenCanvas. A browser that cannot write WebP writes a PNG
// instead: Safari's page canvas, and WebKitGTK 2.52's OffscreenCanvas (2026-12-02; its page
// canvas was not measured). The Export dialog offers WebP only where both write it.

interface WebpProbeEnv {
  /** a 1 × 1 page canvas's `toDataURL('image/webp')` */
  page(): string
  /** a 1 × 1 OffscreenCanvas's `convertToBlob({ type: 'image/webp' })` type; absent without one */
  offscreen?: () => Promise<string>
}

const browserEnv = (): WebpProbeEnv => ({
  page: () => {
    const c = document.createElement('canvas')
    c.width = c.height = 1
    return c.toDataURL('image/webp')
  },
  ...(typeof OffscreenCanvas !== 'undefined'
    ? {
        offscreen: async () => {
          const c = new OffscreenCanvas(1, 1)
          c.getContext('2d')
          return (await c.convertToBlob({ type: 'image/webp' })).type
        },
      }
    : {}),
})

let asked: Promise<boolean> | null = null

/** true where the page canvas and the OffscreenCanvas both write WebP; asked once */
export function canEncodeWebpFrames(env?: WebpProbeEnv): Promise<boolean> {
  if (!env && asked) return asked
  const probe = (async () => {
    const e = env ?? browserEnv()
    if (!e.page().startsWith('data:image/webp')) return false
    return !e.offscreen || (await e.offscreen()) === 'image/webp'
  })().catch(() => false)
  if (!env) asked = probe
  return probe
}
