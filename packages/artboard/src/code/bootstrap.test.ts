// SPDX-License-Identifier: Apache-2.0
// docs/spec/code-layer.md, 3: the code page's worker side of the seek contract, with the
// worker's globals and its offscreen canvas stood in for (the real worker imports the
// script as a data: script)
import { afterEach, describe, expect, it, vi } from 'vitest'
import { start, type CodeScope, type Glad } from './bootstrap'
import { codeSrc } from './model'
import { canvasSize, type CodeInit, type HostMessage, type PageMessage } from './protocol'

function fakeScope(): CodeScope {
  return Object.assign(new EventTarget(), {
    performance: { now: () => 123 },
    Date: { now: () => 1 },
    Math: { random: () => 0.5 },
    createImageBitmap: async () => new ArrayBuffer(8),
  }) as unknown as CodeScope
}

/** runs the script with the worker's globals as the real worker gives them */
const runIn = (script: string, scope: CodeScope) => {
  const w = scope as unknown as Record<string, unknown> & { glad: Glad }
  new Function('glad', 'performance', 'Date', 'Math', 'requestAnimationFrame', script)(
    w.glad,
    w.performance,
    w.Date,
    w.Math,
    (callback: FrameRequestCallback) => scope.requestAnimationFrame(callback),
  )
}

const ports: MessagePort[] = []
afterEach(() => {
  for (const port of ports.splice(0)) port.close()
})

/** an offscreen canvas without a context unless a test gives one */
const fakeCanvas = (ctx: unknown = null) =>
  ({ width: 0, height: 0, getContext: () => ctx }) as unknown as OffscreenCanvas

async function page(script: string, init: Partial<CodeInit> = {}, canvas = fakeCanvas()) {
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
  const win = fakeScope()
  await start(
    {
      init: {
        script,
        runtime: 'canvas2d',
        params: { speed: 2 },
        seed: 42,
        width: 200,
        height: 100,
        pixelRatio: 1,
        ...init,
      },
      port: port1,
      canvas,
    },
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
    const { glad, next, send } = await page(
      'glad.render = () => {}',
      { pixelRatio: 2 },
      fakeCanvas(ctx),
    )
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

  it('WebGL 2 preserves the drawing buffer and resets the viewport before every render', async () => {
    const gl = { viewport: vi.fn() }
    const getContext = vi.fn(() => gl)
    const canvas = { width: 0, height: 0, getContext } as unknown as OffscreenCanvas
    const { glad, next, send } = await page(
      'glad.render = () => {}',
      { runtime: 'webgl2', pixelRatio: 2 },
      canvas,
    )
    await next()
    // a capture reads the buffer after the render, so it must not be cleared in between
    expect(getContext).toHaveBeenCalledWith('webgl2', {
      preserveDrawingBuffer: true,
      premultipliedAlpha: true,
    })
    expect(glad.gl).toBe(gl)
    expect(glad.ctx).toBeUndefined()
    send({ op: 'render', id: 1, t: 0 })
    await next()
    expect(gl.viewport).toHaveBeenLastCalledWith(0, 0, 400, 200)
    send({ op: 'resize', width: 50, height: 25, pixelRatio: 1 })
    send({ op: 'render', id: 2, t: 0 })
    await next()
    expect(gl.viewport).toHaveBeenLastCalledWith(0, 0, 50, 25)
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

  it('a capture of a canvas the script resized is refused', async () => {
    const { next, send } = await page('glad.render = () => { glad.canvas.width = 8000 }')
    await next()
    send({ op: 'capture', id: 5, t: 0 })
    expect(await next()).toEqual({
      op: 'error',
      id: 5,
      message: 'Error: the script changed the canvas size',
    })
  })

  it("the worker imports the author's script as a data: script", async () => {
    // docs/spec/code-layer.md, 2: WebKit loads no blob: script of an opaque origin under COEP
    const scope = fakeScope()
    const urls: string[] = []
    scope.importScripts = (...u: string[]) => {
      urls.push(...u)
      ;(scope as unknown as { glad: Glad }).glad.render = () => {}
    }
    const { port1, port2 } = new MessageChannel()
    ports.push(port1, port2)
    const script = 'glad.render = () => {} // é'
    const init = { script, runtime: 'canvas2d', params: {}, seed: 1, width: 2, height: 2 }
    await start(
      { init: { ...init, pixelRatio: 1 } as CodeInit, port: port1, canvas: fakeCanvas() },
      scope,
    )
    expect(urls).toEqual([codeSrc(script)])
  })

  it('a script over 8 MB is refused with a message that says so', async () => {
    // WebKit loads a 12 MB data: script and fails a 40 MB one without saying why
    const scope = fakeScope()
    let imported = false
    scope.importScripts = () => {
      imported = true
    }
    const { port1, port2 } = new MessageChannel()
    ports.push(port1, port2)
    const answer = new Promise((resolve) => (port2.onmessage = (event) => resolve(event.data)))
    const script = `glad.render = () => {} //${'x'.repeat(8 * 1024 * 1024)}`
    const init = { script, runtime: 'canvas2d', params: {}, seed: 1, width: 2, height: 2 }
    await start(
      { init: { ...init, pixelRatio: 1 } as CodeInit, port: port1, canvas: fakeCanvas() },
      scope,
    )
    expect(await answer).toEqual({
      op: 'error',
      message: 'Error: the script is larger than 8 MB, the most a code element runs',
    })
    expect(imported).toBe(false)
  })
})
