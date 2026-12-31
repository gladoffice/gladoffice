// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Warp Text's live preview (docs/spec/image-editor.md, Tools › Text: Warp Text).
import { waitFor } from '@testing-library/svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { commitText, restyleText, textAt, type TextSpec } from '../src/text/commit'
import * as warp from '../src/text/warp'
import { WarpPreview } from '../src/text/warp-preview.svelte'
import type { ToolContext } from '../src/tools/context'
import type { Box } from '../src/transform'
import { boxes, solid } from './harness'

vi.mock('../src/text/warp', async (actual) => {
  const real = await actual<typeof import('../src/text/warp')>()
  return { ...real, warpInto: vi.fn(real.warpInto) }
})

const spec: TextSpec = {
  x: 4,
  y: 10,
  value: 'Hello',
  font: 'Noto Sans',
  size: 6,
  bold: true,
  color: '#ff0000',
  box: { extra: { strokeWidth: 0 }, css: '' },
}
const ARC = { style: 'arc' as const, bend: 100, h: 0, v: 0 }
const top = (data: Uint8ClampedArray) => {
  for (let y = 0; y < 30; y++) for (let x = 0; x < 40; x++) if (data[(y * 40 + x) * 4 + 3]) return y
  return 30
}

/** a document with a text layer, and a context whose composites record what the canvas showed */
async function setup() {
  const doc = new PictureDoc(40, 30, solid(40, 30, [255, 255, 255, 255]))
  await commitText({ doc, t: (k: string) => k } as unknown as ToolContext, spec)
  const layer = doc.layers[1]!
  // the picture shown is the lettering alone
  doc.layers[0]!.visible = false
  const shown: Uint8ClampedArray[] = []
  const ctx = {
    doc,
    t: (k: string) => k,
    view: { zoom: 1, x: 0, y: 0 },
    enqueue: async (f: () => unknown) => f(),
    recomposite: (_: unknown, source = (box: Box) => doc.flattenBox(box)) =>
      shown.push(source([0, 0, 40, 30]).data),
  } as unknown as ToolContext
  return { doc, layer, shown, ctx }
}

/** frames run when `flush` is called */
function frames() {
  const queued: (() => void)[] = []
  vi.stubGlobal('requestAnimationFrame', (f: () => void) => queued.push(f))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  return () => queued.splice(0).forEach((f) => f())
}

describe('Warp text preview', () => {
  beforeEach(() => {
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
      this: HTMLCanvasElement,
    ) {
      return boxes(this) as unknown as CanvasRenderingContext2D
    } as never)
    vi.mocked(warp.warpInto).mockClear()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('Warp text previews live on the canvas and changes the layer only on OK', async () => {
    const { doc, layer, shown, ctx } = await setup()
    const before = new Uint8ClampedArray(layer.pixels.data)
    const steps = doc.history.steps.length
    const flush = frames()
    const preview = new WarpPreview(ctx, layer)
    await preview.ready
    preview.show(ARC)
    flush()
    await waitFor(() => expect(shown.length).toBeGreaterThan(0))
    // the canvas shows the arc; the layer and the history are as they were
    expect(top(shown.at(-1)!)).toBeLessThan(top(before))
    expect([...layer.pixels.data]).toEqual([...before])
    expect(doc.history.steps).toHaveLength(steps)
    await preview.ok(ARC)
    expect(layer.text!.spec.warp).toMatchObject({ style: 'arc' })
    expect(top(layer.pixels.data)).toBeLessThan(top(before))
    expect(doc.history.steps).toHaveLength(steps + 1)
  })

  it('the warp preview warps once a frame however many values come in', async () => {
    const { layer, shown, ctx } = await setup()
    const flush = frames()
    const preview = new WarpPreview(ctx, layer)
    await preview.ready
    for (const bend of [10, 20, 30, 40]) preview.show({ ...ARC, bend })
    expect(warp.warpInto).not.toHaveBeenCalled()
    flush()
    await waitFor(() => expect(shown.length).toBeGreaterThan(0))
    expect(warp.warpInto).toHaveBeenCalledTimes(1)
    // a lower bend after a higher one: the canvas shows only the new arc, as a fresh preview does
    preview.show({ ...ARC, bend: 100 })
    flush()
    await waitFor(() => expect(shown.length).toBeGreaterThan(1))
    preview.show({ ...ARC, bend: 10 })
    flush()
    await waitFor(() => expect(shown.length).toBeGreaterThan(2))
    const fresh = new WarpPreview(ctx, layer)
    await fresh.ready
    fresh.show({ ...ARC, bend: 10 })
    flush()
    await waitFor(() => expect(shown.length).toBeGreaterThan(3))
    expect([...shown.at(-1)!]).toEqual([...shown.at(-2)!])
  })

  it('a warp preview that is ready after Cancel shows nothing', async () => {
    const { layer, shown, ctx } = await setup()
    const flush = frames()
    const preview = new WarpPreview(ctx, layer)
    preview.show(ARC)
    preview.cancel()
    const after = shown.length
    await preview.ready
    flush()
    expect(shown.length).toBe(after)
    expect(warp.warpInto).not.toHaveBeenCalled()
  })

  it('Warp text OK is its own step, and none when the warp is unchanged', async () => {
    const { doc, layer, ctx } = await setup()
    frames()
    // a restyle just before: OK does not join it
    await restyleText(ctx, layer, () => ({ ...textAt(layer), color: '#00ff00' }))
    const steps = doc.history.steps.length
    const preview = new WarpPreview(ctx, layer)
    await preview.ready
    await preview.ok(ARC)
    expect(doc.history.steps).toHaveLength(steps + 1)
    const again = new WarpPreview(ctx, layer)
    await again.ready
    await again.ok({ ...ARC })
    expect(doc.history.steps).toHaveLength(steps + 1)
  })
})
