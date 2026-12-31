// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Filters in a worker (docs/spec/image-editor.md, Off the page): the dialog's preview and OK
// run the filter's pixel map in a filter worker of their own. A stand-in Worker answers with
// the real worker's code (`src/filters/filter.worker.ts`).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { loadFilter, openFilter, type FilterValues } from '../src/filters/filter'
import { runFilter, type FilterRequest } from '../src/filters/filter.worker'
import type { Pixels } from '../src/pixels'
import type { ToolContext } from '../src/tools/context'
import type { Box } from '../src/transform'
import { at, solid, stubBrowser } from './harness'

class FakeWorker {
  static made: FakeWorker[] = []
  onmessage: ((event: { data: unknown }) => void) | null = null
  onerror: unknown = null
  onmessageerror: unknown = null
  terminated = false
  request: FilterRequest | undefined
  transfer: Transferable[] = []
  constructor() {
    FakeWorker.made.push(this)
  }
  postMessage(request: FilterRequest, transfer: Transferable[] = []) {
    this.request = request
    this.transfer = transfer
  }
  terminate() {
    this.terminated = true
  }
  /** answers as the filter worker does: its progress, then the pixels */
  async answer() {
    const pixels = await runFilter(this.request!, (share) =>
      this.onmessage?.({ data: { progress: share } }),
    )
    this.onmessage?.({ data: { pixels } })
  }
}

/** a picture whose left half is black and right half white, opaque */
function halves(width: number, height: number): Pixels {
  const p = solid(width, height, [0, 0, 0, 255])
  for (let y = 0; y < height; y++)
    for (let x = width / 2; x < width; x++) p.data.set([255, 255, 255, 255], (y * width + x) * 4)
  return p
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

type Props = {
  session: { show(v: FilterValues): void; ok(v: FilterValues): Promise<void>; cancel(): void }
}

function setup() {
  const doc = new PictureDoc(40, 30, halves(40, 30))
  const notices: string[] = []
  const drawn: number[] = []
  let job = new AbortController()
  let props: Props | undefined
  const ctx = {
    doc,
    version: 0,
    busy: false,
    enqueue: <T>(command: () => T | Promise<T>) => Promise.resolve(command()),
    hold(this: { busy: boolean }) {
      this.busy = true
    },
    release(this: { busy: boolean }) {
      this.busy = false
    },
    view: { zoom: 1, x: 0, y: 0 },
    lang: 'en',
    setLastFilter() {},
    notice: (message: string) => notices.push(message),
    t: (k: string) => k,
    percent: (share: number) => `${Math.round(share * 100)}%`,
    cancellable: () => (job = new AbortController()).signal,
    // what the canvas shows at the edge when it redraws
    recomposite: (_: unknown, source = (box: Box) => doc.flattenBox(box)) =>
      drawn.push(source([19, 1, 20, 2]).data[0]!),
    dialog: (_: unknown, p: Props) => (props = p),
  } as unknown as ToolContext
  return { doc, notices, drawn, ctx, props: () => props!, job: () => job }
}

beforeEach(() => {
  stubBrowser()
  FakeWorker.made = []
  vi.stubGlobal('Worker', FakeWorker)
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => (run(0), 1))
})
afterEach(() => {
  vi.unstubAllGlobals()
})

describe('filters in a worker', () => {
  it('a filter previews in its worker, newest values winning, and Cancel terminates it', async () => {
    const { doc, drawn, ctx, props } = setup()
    const before = [...doc.layer.pixels.data]
    openFilter(ctx, await loadFilter('gaussian-blur'))
    props().session.show({ radius: 1 })
    props().session.show({ radius: 2 })
    props().session.show({ radius: 3 })
    // one run at a time, on a copy of the layer that is transferred
    expect(FakeWorker.made).toHaveLength(1)
    const first = FakeWorker.made[0]!
    expect(first.request!.name).toBe('gaussian-blur')
    expect(first.request!.values).toEqual({ radius: 1 })
    expect(first.request!.src.data.buffer).not.toBe(doc.layer.pixels.data.buffer)
    expect(first.transfer).toEqual([first.request!.src.data.buffer])
    await first.answer()
    await settle()
    // its result is drawn; then only the newest values run
    expect(drawn).toHaveLength(1)
    expect(drawn[0]).toBeGreaterThan(0)
    expect(FakeWorker.made).toHaveLength(2)
    expect(FakeWorker.made[1]!.request!.values).toEqual({ radius: 3 })
    // the layer keeps its pixels while previewing
    expect([...doc.layer.pixels.data]).toEqual(before)
    props().session.cancel()
    expect(FakeWorker.made[1]!.terminated).toBe(true)
    expect(doc.history.steps).toHaveLength(0)
  })

  it('OK runs the filter in its worker with its share done; Cancel records no step', async () => {
    const { doc, notices, ctx, props, job } = setup()
    openFilter(ctx, await loadFilter('gaussian-blur'))
    const done = props().session.ok({ radius: 2 })
    await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(1))
    expect(ctx.busy).toBe(true)
    await FakeWorker.made[0]!.answer()
    await done
    expect(notices.some((n) => /^Applying the filter… \d+%$/.test(n))).toBe(true)
    expect(notices.at(-1)).toBe('')
    expect(ctx.busy).toBe(false)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['gaussianBlur'])
    const once = [...doc.layer.pixels.data]
    expect(at(doc.layer.pixels, 19, 1)[0]).toBeGreaterThan(0)

    // a second OK, cancelled while it runs
    openFilter(ctx, await loadFilter('gaussian-blur'))
    const cancelled = props().session.ok({ radius: 4 })
    await vi.waitFor(() => expect(FakeWorker.made).toHaveLength(2))
    job().abort()
    await cancelled
    expect(FakeWorker.made[1]!.terminated).toBe(true)
    expect(doc.history.steps).toHaveLength(1)
    expect([...doc.layer.pixels.data]).toEqual(once)
    expect(ctx.busy).toBe(false)
  })

  it('a filter without a worker runs on the page', async () => {
    vi.stubGlobal('Worker', undefined)
    const { doc, ctx, props } = setup()
    openFilter(ctx, await loadFilter('gaussian-blur'))
    await props().session.ok({ radius: 2 })
    expect(FakeWorker.made).toHaveLength(0)
    expect(doc.history.steps.map((s) => s.label)).toEqual(['gaussianBlur'])
    expect(at(doc.layer.pixels, 19, 1)[0]).toBeGreaterThan(0)
  })
})
