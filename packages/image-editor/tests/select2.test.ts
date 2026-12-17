// SPDX-License-Identifier: Apache-2.0
// Quick selection and Select subject (docs/spec/image-editor.md, Full image editor → More
// selection tools), driven through the handler and the command with a small context; the
// cut-out model is a stub.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PictureDoc } from '../src/doc'
import { select2 } from '../src/packs/select2'
import type { Pixels } from '../src/pixels'
import { bounds, combine } from '../src/selection'
import type { ToolContext, ToolPointer } from '../src/tools/context'
import { quickSelect, type QuickSelectHandler } from '../src/tools/quick-select'
import { boxMask } from './harness'

/** the stub model: what it was given, and its answer */
type Progress = (loaded: number, total: number) => void
const model = {
  sent: [] as Pixels[],
  answer: async (_: Pixels, _progress?: Progress, _signal?: AbortSignal) =>
    new Uint8ClampedArray(0),
}
vi.mock('@gladoffice/cutout/subject', () => ({
  findSubject: (p: Pixels, progress?: Progress, signal?: AbortSignal) => {
    model.sent.push(p)
    return model.answer(p, progress, signal)
  },
  downloadFailedText: async (error: unknown, code: string) =>
    String(error).includes('Cannot load') ? `downloadFailed ${code}` : null,
}))

function context(
  doc: PictureDoc,
  notices: string[] = [],
  job = new AbortController(),
): ToolContext {
  return {
    doc,
    view: { zoom: 1, x: 0, y: 0 },
    colors: { foreground: '#ff0000', background: '#ffffff' },
    brush: { size: 4, opacity: 100, hardness: 100, smoothing: 0, strength: 50 },
    version: 0,
    busy: false,
    enqueue: <T>(command: () => T | Promise<T>) => Promise.resolve(command()),
    hold(this: { busy: boolean }) {
      this.busy = true
    },
    release(this: { busy: boolean }) {
      this.busy = false
    },
    cancellable: () => job.signal,
    percent: (share: number) => `${Math.round(share * 100)}%`,
    select: (m, mode) => {
      const next = combine(doc.selection, m, mode)
      doc.selection = bounds(next, doc.width, doc.height) ? next : null
    },
    setSelection: (m) => (doc.selection = m),
    recomposite() {},
    draw() {},
    notice: (message) => notices.push(message),
    t: (k, params) => (params?.percent ? `${k} ${params.percent}` : k),
    snapshot: () => doc.flatten(),
    rgb: () => [255, 0, 0],
    dialog() {},
    undo: () => doc.undo(),
    redo: () => doc.redo(),
  } as ToolContext
}

const p = (x: number, y: number, extra: Partial<ToolPointer> = {}): ToolPointer => ({
  x,
  y,
  sx: x,
  sy: y,
  pressure: 1,
  pointerType: 'mouse',
  button: 0,
  buttons: 1,
  shift: false,
  alt: false,
  mod: false,
  clicks: 1,
  points: [{ x, y, pressure: 1 }],
  ...extra,
})

/** 40 × 30: a slightly noisy red left half (x < 20), a blue right half */
function twoHalves(): Pixels {
  const width = 40
  const height = 30
  const data = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const n = ((x * 7 + y * 13) % 5) * 4
      data.set(x < 20 ? [200 + n, 30 + n, 30] : [30, 40, 200 + n], (y * width + x) * 4)
      data[(y * width + x) * 4 + 3] = 255
    }
  return { width, height, data }
}

const count = (mask: Uint8Array | null, test: (x: number, y: number) => boolean, w = 40) =>
  mask ? [...mask].filter((v, i) => v > 0 && test(i % w, Math.floor(i / w))).length : 0

describe('quick selection', () => {
  /** the frames asked for, run by `frame()` */
  let frames: FrameRequestCallback[] = []
  const frame = () => {
    const due = frames
    frames = []
    for (const run of due) run(0)
  }
  beforeEach(() => {
    frames = []
    vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run))
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames[id - 1] = () => {}
    })
  })
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('quick selection paints once a frame and the release paints the rest', () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const selects: Uint8Array[] = []
    const ctx = context(doc)
    const select = ctx.select
    ctx.select = (m, mode, label) => {
      selects.push(m.slice())
      select(m, mode, label)
    }
    const tool = quickSelect(ctx) as QuickSelectHandler
    // the press paints at once
    tool.down(p(5, 5))
    expect(selects).toHaveLength(1)
    // three moves in one frame: nothing until the frame, then one paint
    tool.move(p(6, 5))
    tool.move(p(7, 5))
    tool.move(p(8, 5))
    expect(selects).toHaveLength(1)
    expect(frames).toHaveLength(1)
    frame()
    expect(selects).toHaveLength(2)
    // a move then the release: the release paints what is left, and the frame does nothing more
    tool.move(p(30, 10))
    tool.up(p(30, 10))
    expect(selects).toHaveLength(3)
    frame()
    expect(selects).toHaveLength(3)
    // the red half grew whole, and the stroke's end reached into the blue half
    expect(count(doc.selection, (x) => x < 20)).toBe(20 * 30)
    expect(count(doc.selection, (x) => x >= 20)).toBeGreaterThan(0)
  })

  it('quick selection grows over similar colours and stops at an edge', () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const tool = quickSelect(context(doc)) as QuickSelectHandler
    expect(tool.brushOutline).toBe(true)
    // a short stroke inside the red half selects all of it and none of the blue
    tool.down(p(5, 15))
    tool.move(p(8, 16))
    tool.up(p(8, 16))
    expect(count(doc.selection, (x) => x < 20)).toBe(20 * 30)
    expect(count(doc.selection, (x) => x >= 20)).toBe(0)
    // Shift adds the blue half
    tool.down(p(30, 10, { shift: true }))
    tool.up(p(30, 10, { shift: true }))
    expect(count(doc.selection, () => true)).toBe(40 * 30)
    // Alt takes the red half away again
    tool.down(p(10, 10, { alt: true }))
    tool.up(p(10, 10, { alt: true }))
    expect(count(doc.selection, (x) => x < 20)).toBe(0)
    expect(count(doc.selection, (x) => x >= 20)).toBe(20 * 30)
    // no picture change
    expect(doc.history.steps).toHaveLength(0)
  })

  it('samples the active layer or all layers', () => {
    // the active layer is transparent but for a square; below it the two halves
    const doc = new PictureDoc(40, 30, twoHalves())
    const top = { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4) }
    for (let y = 5; y < 15; y++)
      for (let x = 5; x < 15; x++) top.data.set([0, 200, 0, 255], (y * 40 + x) * 4)
    doc.addLayer(top, 'top')
    const tool = quickSelect(context(doc)) as QuickSelectHandler
    tool.down(p(25, 20))
    tool.up(p(25, 20))
    // the layer alone: everything transparent around the square
    expect(count(doc.selection, () => true)).toBe(40 * 30 - 100)
    tool.state.allLayers = true
    tool.down(p(25, 20))
    tool.up(p(25, 20))
    expect(count(doc.selection, (x) => x >= 20)).toBe(20 * 30)
    expect(count(doc.selection, (x) => x < 20)).toBe(0)
  })
})

describe('select subject', () => {
  beforeEach(() => {
    model.sent = []
  })

  it("select subject makes the cut-out's mask the selection", async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const mask = new Uint8ClampedArray(40 * 30)
    for (let y = 10; y < 20; y++) mask.fill(255, y * 40 + 10, y * 40 + 30)
    mask[10 * 40 + 9] = 128
    const notices: string[] = []
    const ctx = context(doc, notices)
    let busy = false
    model.answer = async () => {
      busy = ctx.busy
      return mask
    }
    const command = select2.commands.find((c) => c.id === 'selectSubject')!
    expect(command.menu).toBe('select')
    await command.run(ctx)
    expect(busy).toBe(true)
    expect(notices[0]).toBe('selectSubjectBusy')
    expect(ctx.busy).toBe(false)
    // the visible picture went to the model
    const sent = model.sent[0]!
    expect([sent.width, sent.height]).toEqual([40, 30])
    expect([...sent.data.subarray(0, 4)]).toEqual([...doc.flatten().data.subarray(0, 4)])
    expect([...doc.selection!]).toEqual([...mask])
    expect(doc.history.steps).toHaveLength(0)
    expect(notices.at(-1)).toBe('')
  })

  it('tells when the subject cannot be found', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    model.answer = () => Promise.reject(new Error('no model'))
    const notices: string[] = []
    const ctx = context(doc, notices)
    await select2.commands.find((c) => c.id === 'selectSubject')!.run(ctx)
    expect(ctx.busy).toBe(false)
    expect(doc.selection).toBeNull()
    expect(notices.at(-1)).toBe('selectSubjectFailed')
  })

  it('Select subject says a failed download failed, so choosing it again retries', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    model.answer = () => Promise.reject(new Error('Cannot load /cutout/abc/u2netp.onnx'))
    const notices: string[] = []
    const ctx = { ...context(doc, notices), lang: 'de' }
    await select2.commands.find((c) => c.id === 'selectSubject')!.run(ctx)
    expect(doc.selection).toBeNull()
    expect(notices.at(-1)).toBe('downloadFailed de')
  })

  it("Select subject shows the model's download share, then finds the subject", async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const notices: string[] = []
    model.answer = async (q, progress) => {
      progress?.(1, 4)
      progress?.(2, 4)
      progress?.(4, 4)
      return new Uint8ClampedArray(q.width * q.height).fill(255)
    }
    await select2.commands.find((c) => c.id === 'selectSubject')!.run(context(doc, notices))
    expect(notices).toEqual([
      'selectSubjectBusy',
      'selectSubjectLoading 25%',
      'selectSubjectLoading 50%',
      'selectSubjectBusy',
      '',
    ])
  })

  it('Cancel stops Select subject and leaves the selection and history unchanged', async () => {
    const doc = new PictureDoc(40, 30, twoHalves())
    const before = boxMask(40, 30, [2, 2, 8, 8])
    doc.selection = before
    const notices: string[] = []
    const job = new AbortController()
    const ctx = context(doc, notices, job)
    let heard: AbortSignal | undefined
    model.answer = (q, _progress, signal) => {
      heard = signal
      // the cut-out rejects as a cancellation once its signal aborts
      return new Promise((resolve, reject) => {
        signal?.addEventListener('abort', () => reject(signal.reason))
        setTimeout(() => resolve(new Uint8ClampedArray(q.width * q.height).fill(255)), 50)
      })
    }
    const run = select2.commands.find((c) => c.id === 'selectSubject')!.run(ctx)
    await vi.waitFor(() => expect(heard).toBeDefined())
    job.abort()
    await run
    expect(heard!.aborted).toBe(true)
    expect(doc.selection).toEqual(before)
    expect(doc.history.steps).toHaveLength(0)
    expect(ctx.busy).toBe(false)
    expect(notices.at(-1)).toBe('')
    expect(notices).not.toContain('selectSubjectFailed')
  })

  it('scales a large picture down for the model and its mask back up', async () => {
    const doc = new PictureDoc(4096, 2)
    model.answer = async (q) => new Uint8ClampedArray(q.width * q.height).fill(255)
    await select2.commands.find((c) => c.id === 'selectSubject')!.run(context(doc))
    const sent = model.sent[0]!
    expect([sent.width, sent.height]).toEqual([2048, 1])
    expect(doc.selection).toHaveLength(4096 * 2)
    expect(doc.selection!.every((v) => v === 255)).toBe(true)
  })
})
