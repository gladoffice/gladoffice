// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 3: the code page's side of the seek contract, with the page's
// globals stood in for (the real page runs the script as a blob: script)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { canvasSize, start, type Glad } from './bootstrap'
import type { CodeInit, HostMessage, PageMessage } from './protocol'

type Win = Window & typeof globalThis

function fakeWindow(): Win {
  return Object.assign(new EventTarget(), {
    document,
    performance: { now: () => 123 },
    Date: { now: () => 1 },
    Math: { random: () => 0.5 },
    createImageBitmap: async () => new ArrayBuffer(8),
  }) as unknown as Win
}

/** runs the script with the page's globals as the real page gives them */
const runIn = async (script: string, win: Window) => {
  const w = win as unknown as Record<string, unknown> & { glad: Glad }
  new Function('glad', 'performance', 'Date', 'Math', 'requestAnimationFrame', script)(
    w.glad,
    w.performance,
    w.Date,
    w.Math,
    (callback: FrameRequestCallback) => win.requestAnimationFrame(callback),
  )
}

const ports: MessagePort[] = []
// jsdom has no canvas: no context unless a test gives one
beforeEach(() => {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
})
afterEach(() => {
  for (const port of ports.splice(0)) port.close()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

async function page(script: string, init: Partial<CodeInit> = {}) {
  const { port1, port2 } = new MessageChannel()
  ports.push(port1, port2)
  const inbox: PageMessage[] = []
  let wake = () => {}
  port2.onmessage = (event: MessageEvent<PageMessage>) => {
    inbox.push(event.data)
    wake()
  }
  const next = async (): Promise<PageMessage> => {
    while (!inbox.length) await new Promise<void>((resolve) => (wake = resolve))
    return inbox.shift()!
  }
  const win = fakeWindow()
  await start(
    {
      script,
      runtime: 'canvas2d',
      params: { speed: 2 },
      seed: 42,
      width: 200,
      height: 100,
      pixelRatio: 1,
      ...init,
    },
    port1,
    win,
    runIn,
  )
  const send = (message: HostMessage) => port2.postMessage(message)
  return {
    win,
    glad: (win as unknown as { glad: Glad & Record<string, unknown> }).glad,
    next,
    send,
  }
}

describe('the code page', () => {
  it('the page clock is the moment being drawn, not the wall clock', async () => {
    const { glad, next, send } = await page(
      'glad.seen = []; glad.render = (t) => glad.seen.push([t, performance.now(), Date.now()])',
    )
    expect(await next()).toEqual({ op: 'ready' })
    send({ op: 'render', id: 1, t: 1.5 })
    expect(await next()).toEqual({ op: 'rendered', id: 1 })
    send({ op: 'render', id: 2, t: 0.25 })
    expect(await next()).toEqual({ op: 'rendered', id: 2 })
    expect(glad.seen).toEqual([
      [1.5, 1500, 946_684_800_000 + 1500],
      [0.25, 250, 946_684_800_000 + 250],
    ])
  })

  it('animation frames wait for the next render', async () => {
    const { glad, next, send } = await page(`
      glad.frames = []
      const loop = (now) => { glad.frames.push(now); requestAnimationFrame(loop) }
      requestAnimationFrame(loop)
      glad.render = () => {}`)
    await next()
    expect(glad.frames).toEqual([])
    send({ op: 'render', id: 1, t: 1 })
    await next()
    send({ op: 'render', id: 2, t: 2 })
    await next()
    expect(glad.frames).toEqual([1000, 2000])
  })

  it('random numbers in a render depend only on the seed and the moment', async () => {
    const { glad, next, send } = await page(`
      glad.setup = Math.random()
      glad.seen = []
      glad.render = (t) => glad.seen.push(Math.random())`)
    await next()
    for (const [id, t] of [
      [1, 2],
      [2, 3],
      [3, 2],
    ] as const) {
      send({ op: 'render', id, t })
      await next()
    }
    const [a, b, c] = glad.seen as number[]
    expect(a).toBe(c)
    expect(a).not.toBe(b)
    expect(glad.setup).not.toBe(0.5)
    const again = await page('glad.setup = glad.random(); glad.render = () => {}')
    expect(again.glad.setup).toBe(glad.setup)
  })

  it('the 2D context draws in the element px', async () => {
    const ctx = { setTransform: vi.fn() }
    vi.mocked(HTMLCanvasElement.prototype.getContext).mockReturnValue(
      ctx as unknown as CanvasRenderingContext2D,
    )
    const { glad, next, send } = await page('glad.render = () => {}', { pixelRatio: 2 })
    await next()
    expect([glad.canvas.width, glad.canvas.height]).toEqual([400, 200])
    expect(glad.ctx).toBe(ctx)
    expect(glad.params).toEqual({ speed: 2 })
    send({ op: 'render', id: 1, t: 0 })
    await next()
    expect(ctx.setTransform).toHaveBeenCalledWith(2, 0, 0, 2, 0, 0)
    send({ op: 'resize', width: 50, height: 25, pixelRatio: 1 })
    send({ op: 'render', id: 2, t: 0 })
    await next()
    expect([glad.width, glad.canvas.width, glad.canvas.height]).toEqual([50, 50, 25])
    expect(canvasSize(10_000, 100, 1)).toEqual({ width: 4096, height: 41 })
  })

  it('a render answers when its promise settles', async () => {
    const { glad, next, send } = await page(`
      glad.render = () => new Promise((resolve) => { glad.finish = resolve })`)
    await next()
    send({ op: 'render', id: 7, t: 1 })
    await vi.waitFor(() => expect(glad.finish).toBeTypeOf('function'))
    let answered = false
    void next().then(() => (answered = true))
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(answered).toBe(false)
    ;(glad.finish as () => void)()
    await vi.waitFor(() => expect(answered).toBe(true))
  })

  it('a script without render reports it', async () => {
    expect(await (await page('glad.nothing = 1')).next()).toEqual({
      op: 'error',
      message: 'Error: glad.render is not a function',
    })
    expect(await (await page('throw new RangeError("bad setup")')).next()).toEqual({
      op: 'error',
      message: 'RangeError: bad setup',
    })
    const { next, send } = await page('glad.render = (t) => { if (t > 1) throw new Error("late") }')
    await next()
    send({ op: 'render', id: 3, t: 2 })
    expect(await next()).toEqual({ op: 'error', id: 3, message: 'Error: late' })
  })

  it('a capture returns the frame drawn', async () => {
    const { glad, next, send } = await page('glad.render = (t) => { glad.drawn = t }')
    await next()
    send({ op: 'capture', id: 4, t: 3 })
    const answer = (await next()) as Extract<PageMessage, { op: 'captured' }>
    expect(answer.op).toBe('captured')
    expect(answer.id).toBe(4)
    expect((answer.bitmap as unknown as ArrayBuffer).byteLength).toBe(8)
    expect(glad.drawn).toBe(3)
  })
})
