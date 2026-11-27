// SPDX-License-Identifier: Apache-2.0
// Checks the settings search with traces of known pixel error and complexity.
import { expect, it } from 'vitest'
import { candidates, findBestSettings } from '../src/autotune'
import { DEFAULTS, type TraceSettings } from '../src/settings'
import type { Rgba, SubPath, TraceResult } from '../src/types'

const base: TraceSettings = {
  ...DEFAULTS,
  preset: 'custom',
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

it('tries six ordered candidates with clamped changes and keeps all other settings', () => {
  const settings: TraceSettings = { ...base, detail: 4, smoothness: 94, layers: 'cutout' }
  expect(candidates(settings)).toEqual([
    settings,
    { ...settings, detail: 0 },
    { ...settings, detail: 24 },
    { ...settings, smoothness: 74 },
    { ...settings, smoothness: 100 },
    { ...settings, layers: 'stacked' },
  ])
})

it('chooses the lowest error plus node cost after tracing each reduced candidate in order', async () => {
  const seen: TraceSettings[] = []
  let tracing = false
  const result = await findBestSettings(
    input,
    base,
    async (image, settings) => {
      expect(tracing).toBe(false)
      tracing = true
      await Promise.resolve()
      expect([image.width, image.height]).toEqual([20, 20])
      seen.push(settings)
      tracing = false
      return makeTrace(image, settings)
    },
    { longEdge: 20 },
  )
  expect(seen).toEqual(candidates(base))
  expect(result.settings).toEqual({ ...base, smoothness: 80 })
  expect(result.scores).toHaveLength(6)
  expect(result.scores[2]).toMatchObject({ error: 0, nodes: 30_003, score: 15.0015 })
  expect(result.scores[4]).toMatchObject({ error: 6.4, nodes: 4, score: 6.402 })
})

it('chooses the most accurate trace when lambda is zero', async () => {
  const { settings, scores } = await findBestSettings(
    input,
    base,
    async (image, choice) => makeTrace(image, choice),
    { lambda: 0 },
  )
  expect(settings).toEqual({ ...base, detail: 60 })
  expect(scores[2]?.score).toBe(0)
})

it('keeps the earliest candidate when scores tie', async () => {
  const result = await findBestSettings(input, base, async (image) => makeTrace(image, base))
  expect(result.settings).toBe(base)
})

it('stops before the next trace when aborted during a candidate', async () => {
  const controller = new AbortController()
  const seen: TraceSettings[] = []
  const pending = findBestSettings(
    input,
    base,
    async (image, settings) => {
      seen.push(settings)
      await Promise.resolve()
      controller.abort()
      return makeTrace(image, settings)
    },
    { signal: controller.signal },
  )
  await expect(pending).rejects.toBeInstanceOf(DOMException)
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
  expect(seen).toEqual([base])
})
