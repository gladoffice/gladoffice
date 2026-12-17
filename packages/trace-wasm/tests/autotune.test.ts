// SPDX-License-Identifier: Apache-2.0
// Checks the settings search with traces of known pixel error and complexity.
import { expect, it } from 'vitest'
import { findBestSettings } from '../src/autotune'
import { DEFAULTS, type TraceSettings } from '../src/settings'
import type { Rgba, SubPath, TraceResult } from '../src/types'

const base: TraceSettings = {
  ...DEFAULTS,
  preset: 'flat',
  palette: { colors: [[0, 0, 0]], strict: true },
  gradients: true,
}
const input: Rgba = { width: 40, height: 40, data: new Uint8ClampedArray(40 * 40 * 4) }
for (let i = 3; i < input.data.length; i += 4) input.data[i] = 255

function makeTrace(image: Rgba, settings: TraceSettings): TraceResult {
  const { width, height } = image
  const mostAccurate = settings.detail > base.detail
  const right = mostAccurate ? width : width - (settings.smoothness > base.smoothness ? 0.5 : 2)
  const path: SubPath = [{ type: 'M', x: 0, y: 0 }]
  const segments = mostAccurate ? 30_000 : 1
  for (let i = 1; i <= segments; i++) path.push({ type: 'L', x: (right * i) / segments, y: 0 })
  path.push({ type: 'L', x: right, y: height }, { type: 'L', x: 0, y: height }, { type: 'Z' })
  return {
    width,
    height,
    palette: [[0, 0, 0]],
    shapes: [{ color: 0, subpaths: [path] }],
    background: -1,
  }
}

it('tries six ordered candidates with clamped changes and keeps all other settings', async () => {
  const settings: TraceSettings = { ...base, detail: 4, smoothness: 94, layers: 'cutout' }
  const seen: TraceSettings[] = []
  await findBestSettings(input, settings, async (image, choice) => {
    seen.push(choice)
    return makeTrace(image, choice)
  })
  expect(seen).toEqual([
    settings,
    { ...settings, detail: 0 },
    { ...settings, detail: 24 },
    { ...settings, smoothness: 74 },
    { ...settings, smoothness: 100 },
    { ...settings, layers: 'stacked' },
  ])
})

it('chooses the lowest error plus node cost after tracing each reduced candidate in order', async () => {
  let tracing = false
  const settings = await findBestSettings(
    input,
    base,
    async (image, choice) => {
      expect(tracing).toBe(false)
      tracing = true
      await Promise.resolve()
      expect([image.width, image.height]).toEqual([20, 20])
      tracing = false
      return makeTrace(image, choice)
    },
    { longEdge: 20 },
  )
  expect(settings).toEqual({ ...base, smoothness: 80 })
})

it('chooses the most accurate trace when lambda is zero', async () => {
  const settings = await findBestSettings(
    input,
    base,
    async (image, choice) => makeTrace(image, choice),
    { lambda: 0 },
  )
  expect(settings).toEqual({ ...base, detail: 60 })
})

it('keeps the earliest candidate when scores tie', async () => {
  const settings = await findBestSettings(input, base, async (image) => makeTrace(image, base))
  expect(settings).toBe(base)
})

it('scores only the subject when Ignore background is Subject', async () => {
  // the left half is the subject
  const subject = new Uint8ClampedArray(40 * 40)
  for (let p = 0; p < subject.length; p++) subject[p] = p % 40 < 20 ? 255 : 0
  const alpha = async (settings: TraceSettings) => {
    const seen: number[] = []
    await findBestSettings(
      input,
      settings,
      async (image, choice) => {
        if (!seen.length) seen.push(image.data[3]!, image.data[(image.width - 1) * 4 + 3]!)
        return makeTrace(image, choice)
      },
      { subject },
    )
    return seen
  }
  expect(await alpha({ ...base, ignoreBackground: 'subject' })).toEqual([255, 0])
  expect(await alpha(base)).toEqual([255, 255])
})
