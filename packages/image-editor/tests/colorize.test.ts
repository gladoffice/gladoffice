// SPDX-License-Identifier: Apache-2.0
// The `colorize` op (docs/spec/image-editor.md, Colorize), with a fake model.
import { describe, expect, it, vi } from 'vitest'
import { applyImageOps, type ApplyEnv } from '../src/agent'
import { agentColorize } from '../src/agent/colorize'
import { PictureDoc } from '../src/doc'
import { at, solid } from './harness'

/** the colorize model the agent's op loads (`agentColorize`), mocked: warm colour everywhere */
const model = vi.hoisted(() => ({ signal: undefined as AbortSignal | undefined }))
vi.mock('@gladoffice/cutout/colorize', async () => {
  const { COLORIZE_SIZE, mergeChroma } = await vi.importActual<
    typeof import('@gladoffice/cutout/colorize')
  >('@gladoffice/cutout/colorize')
  return {
    // the worker's merge, without the worker
    colorizeMerge: async (p: never, ab: Float32Array, strength: number) =>
      mergeChroma(p, ab, strength),
    colorizeAb: async (_p: unknown, opts: { signal?: AbortSignal }) => {
      model.signal = opts.signal
      return { ab: new Float32Array(2 * COLORIZE_SIZE ** 2).fill(30), ms: 1 }
    },
  }
})

const grey = () => new PictureDoc(20, 10, solid(20, 10, [128, 128, 128, 255]))
const env: ApplyEnv = { colorize: (picture, strength) => agentColorize(picture, strength) }
const chroma = (rgba: number[]) => Math.max(...rgba.slice(0, 3)) - Math.min(...rgba.slice(0, 3))

describe('colorize op', () => {
  it('the colorize op colours the layer inside the selection in one undo step', async () => {
    const doc = grey()
    await applyImageOps(doc, [{ op: 'selectRect', x: 0, y: 0, width: 10, height: 10 }])
    const steps = doc.history.size
    const result = await applyImageOps(doc, [{ op: 'colorize' }], env)
    if ('failure' in result) throw new Error(JSON.stringify(result.failure))
    expect(result.summary[0]).toMatch(/colorized: mean chroma 0 → \d/)
    expect(doc.history.size).toBe(steps + 1)
    const pixels = doc.layers[0]!.pixels
    expect(chroma(at(pixels, 2, 2))).toBeGreaterThan(20)
    expect(at(pixels, 15, 2)).toEqual([128, 128, 128, 255])
    expect(doc.history.steps.at(-1)!.label).toBe('Colorize')
    doc.undo()
    expect(at(doc.layers[0]!.pixels, 2, 2)).toEqual([128, 128, 128, 255])
    // strength 0 leaves it grey
    const none = grey()
    await applyImageOps(none, [{ op: 'colorize', strength: 0 }], env)
    expect(chroma(at(none.layers[0]!.pixels, 2, 2))).toBeLessThanOrEqual(1)
  })

  it('the colorize op needs its model', async () => {
    const doc = grey()
    expect(await applyImageOps(doc, [{ op: 'colorize' }])).toMatchObject({
      failure: { op: 'colorize', error: /needs its model/ },
    })
    expect(await applyImageOps(doc, [{ op: 'colorize', strength: 151 }], env)).toMatchObject({
      failure: { op: 'colorize' },
    })
    expect(doc.history.size).toBe(0)
  })
})
