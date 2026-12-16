// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 2 and 3: the app's side, with the test as the code page
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { CodeInit, HostMessage, PageMessage } from './protocol'
import { startCode } from './runner'

const INIT: CodeInit = {
  script: 'glad.render = () => {}',
  runtime: 'canvas2d',
  params: {},
  seed: 1,
  width: 100,
  height: 50,
  pixelRatio: 1,
}

const cleanup: (() => void)[] = []
afterEach(() => {
  for (const done of cleanup.splice(0)) done()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

/** a frame whose page the test plays: it gets the init and the port the app sends */
function framed(timeouts: { timeout?: number; startTimeout?: number } = {}) {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const errors: string[] = []
  const runner = startCode(frame, INIT, { onError: (m) => errors.push(m), ...timeouts })
  cleanup.push(() => runner.close())
  // the window of the page the runner's address loaded
  const win = frame.contentWindow!
  const sent: { data: Record<string, unknown>; port: MessagePort }[] = []
  vi.spyOn(win, 'postMessage').mockImplementation(
    ((data: Record<string, unknown>, _origin: string, transfer: MessagePort[]) =>
      void sent.push({ data, port: transfer[0]! })) as unknown as typeof win.postMessage,
  )
  const fromFrame = (data: unknown, source: MessageEventSource | null = win) =>
    dispatchEvent(new MessageEvent('message', { data, origin: 'null', source }))
  /** the page: says it is ready, then answers each request with `answer` */
  const play = (answer: (m: HostMessage, port: MessagePort) => void) => {
    fromFrame({ type: 'gladoffice-content-ready' })
    const { port } = sent[0]!
    cleanup.push(() => port.close())
    const seen: HostMessage[] = []
    port.onmessage = (event: MessageEvent<HostMessage>) => {
      seen.push(event.data)
      answer(event.data, port)
    }
    port.postMessage({ op: 'ready' } satisfies PageMessage)
    return seen
  }
  return { frame, runner, sent, errors, fromFrame, play }
}

describe('the code runner', () => {
  it('the host talks to the code frame over its own port only', async () => {
    const { frame, runner, sent, fromFrame, play } = framed()
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.src).toMatch(/\/code(\.[a-z0-9]+)?\.html$/i)
    // a ready from elsewhere, or not from an opaque origin, is not answered
    fromFrame({ type: 'gladoffice-content-ready' }, window)
    dispatchEvent(
      new MessageEvent('message', {
        data: { type: 'gladoffice-content-ready' },
        origin: 'https://example.com',
        source: frame.contentWindow,
      }),
    )
    expect(sent).toEqual([])
    const seen = play((m, port) => {
      if (m.op === 'render') port.postMessage({ op: 'rendered', id: m.id })
    })
    expect(sent).toHaveLength(1)
    expect(sent[0]!.data).toEqual({ ...INIT, type: 'gladoffice-content' })
    await runner.ready
    // the frame's window messages are never answers
    const drawn = runner.render(1)
    fromFrame({ op: 'rendered', id: 1 })
    await drawn
    expect(seen).toEqual([{ op: 'render', id: 1, t: 1 }])
    // a second ready (the frame reloaded) gets nothing more
    fromFrame({ type: 'gladoffice-content-ready' })
    expect(sent).toHaveLength(1)
  })

  it('renders asked while one is drawn are coalesced to the latest', async () => {
    const { runner, play } = framed()
    let hold: (() => void) | undefined
    const seen = play((m, port) => {
      if (m.op !== 'render') return
      const answer = () => port.postMessage({ op: 'rendered', id: m.id })
      if (m.t === 1) hold = answer
      else answer()
    })
    await runner.ready
    const first = runner.render(1)
    await vi.waitFor(() => expect(hold).toBeTypeOf('function'))
    const later = [runner.render(2), runner.render(3, { scroll: 0.5 })]
    hold!()
    await Promise.all([first, ...later])
    expect(seen).toEqual([
      { op: 'render', id: 1, t: 1 },
      { op: 'render', id: 2, t: 3, info: { scroll: 0.5 } },
    ])
  })

  it('a frame that never answers times out', async () => {
    const { frame, runner, errors, play } = framed({ timeout: 30 })
    play(() => {})
    await runner.ready
    const waiting = [runner.render(1), runner.capture(2)]
    for (const request of waiting)
      await expect(request).rejects.toThrow('The code stopped responding')
    expect(errors).toEqual(['The code stopped responding'])
    // the page and its worker are ended, so a script stuck in a loop stops too
    expect(frame.getAttribute('src')).toBe('about:blank')
    await expect(runner.render(2)).rejects.toThrow()
  })

  it('the watchdog gives the page and setup 15 s and every frame 5 s', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    cleanup.push(() => vi.useRealTimers())
    const quiet = framed()
    let stopped = false
    quiet.runner.ready.catch(() => (stopped = true))
    await vi.advanceTimersByTimeAsync(14_999)
    expect(stopped).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(stopped).toBe(true)
    expect(quiet.errors).toEqual(['The code stopped responding'])

    const slow = framed()
    slow.play(() => {})
    await slow.runner.ready
    let late = false
    slow.runner.render(1).catch(() => (late = true))
    await vi.advanceTimersByTimeAsync(4_999)
    expect(late).toBe(false)
    await vi.advanceTimersByTimeAsync(1)
    expect(late).toBe(true)
    expect(slow.frame.getAttribute('src')).toBe('about:blank')
  })

  it('a page that never loads or a setup that never ends times out and stops the frame', async () => {
    // never loads: no ready from the page
    const quiet = framed({ startTimeout: 30 })
    await expect(quiet.runner.ready).rejects.toThrow('The code stopped responding')
    expect(quiet.errors).toEqual(['The code stopped responding'])
    expect(quiet.frame.getAttribute('src')).toBe('about:blank')
    // loads, takes the port, and its setup never ends
    const stuck = framed({ startTimeout: 30 })
    stuck.fromFrame({ type: 'gladoffice-content-ready' })
    expect(stuck.sent).toHaveLength(1)
    await expect(stuck.runner.ready).rejects.toThrow('The code stopped responding')
    await expect(stuck.runner.capture(1)).rejects.toThrow('The code stopped responding')
    expect(stuck.frame.getAttribute('src')).toBe('about:blank')
    // close() is the same teardown, without an error
    const closed = framed()
    closed.runner.close()
    await expect(closed.runner.ready).rejects.toThrow('closed')
    expect(closed.errors).toEqual([])
    expect(closed.frame.getAttribute('src')).toBe('about:blank')
  })

  it('a reply of the wrong kind or a bitmap of the wrong size answers nothing and is closed', async () => {
    // messages passed as they are, so the stand-in bitmaps keep their class
    class Port {
      other!: Port
      onmessage: ((event: { data: unknown }) => void) | null = null
      postMessage(data: unknown) {
        queueMicrotask(() => this.other.onmessage?.({ data }))
      }
      close() {}
    }
    class Channel {
      port1 = new Port()
      port2 = new Port()
      constructor() {
        this.port1.other = this.port2
        this.port2.other = this.port1
      }
    }
    class Bitmap {
      closed = false
      constructor(
        public width: number,
        public height: number,
      ) {}
      close() {
        this.closed = true
      }
    }
    vi.stubGlobal('MessageChannel', Channel)
    vi.stubGlobal('ImageBitmap', Bitmap)
    const bitmaps: Bitmap[] = []
    const bitmap = (width: number, height: number) => {
      bitmaps.push(new Bitmap(width, height))
      return bitmaps.at(-1)
    }
    const { runner, play } = framed()
    play((m, port) => {
      if (m.op === 'render') {
        // a capture's reply to a render is not its answer
        port.postMessage({ op: 'captured', id: m.id, bitmap: bitmap(100, 50) })
        port.postMessage({ op: 'rendered', id: m.id })
      } else if (m.op === 'capture' && m.id === 2) {
        port.postMessage({ op: 'rendered', id: m.id })
        port.postMessage({ op: 'captured', id: m.id, bitmap: bitmap(100, 50) })
        // a second answer, and one for no request
        port.postMessage({ op: 'captured', id: m.id, bitmap: bitmap(100, 50) })
        port.postMessage({ op: 'captured', id: 99, bitmap: bitmap(100, 50) })
      } else if (m.op === 'capture') {
        port.postMessage({ op: 'captured', id: m.id, bitmap: bitmap(4000, 50) })
      }
    })
    await runner.ready
    await runner.render(1)
    const captured = await runner.capture(2)
    expect(captured).toBe(bitmaps[1])
    await expect(runner.capture(3)).rejects.toThrow('The capture has the wrong size')
    await vi.waitFor(() => expect(bitmaps).toHaveLength(5))
    expect(bitmaps.map((b) => b.closed)).toEqual([true, false, true, true, true])
  })

  it('a script that fails its setup rejects ready and says why', async () => {
    const { runner, errors, fromFrame, sent } = framed()
    fromFrame({ type: 'gladoffice-content-ready' })
    const { port } = sent[0]!
    cleanup.push(() => port.close())
    port.postMessage({ op: 'error', message: 'Error: glad.render is not a function' })
    await expect(runner.ready).rejects.toThrow('glad.render is not a function')
    expect(errors).toEqual(['Error: glad.render is not a function'])
  })
})
