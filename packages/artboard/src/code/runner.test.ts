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
  document.body.replaceChildren()
})

/** a frame whose page the test plays: it gets the init and the port the app sends */
function framed(timeout?: number) {
  const frame = document.createElement('iframe')
  document.body.append(frame)
  const errors: string[] = []
  const runner = startCode(frame, INIT, { onError: (m) => errors.push(m), timeout })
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
    const { runner, errors, play } = framed(30)
    play(() => {})
    await runner.ready
    await expect(runner.render(1)).rejects.toThrow('The code stopped responding')
    expect(errors).toEqual(['The code stopped responding'])
    await expect(runner.render(2)).rejects.toThrow()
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
