// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Where a code element runs (docs/spec/code-layer.md, 6). The frame's runner is a fake: the
// real one is the E2E's (e2e/web/code-layer.spec.ts).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import ElementNode from '../components/canvas/ElementNode.svelte'
import { embedLiveContext } from '../embed/preview.svelte'
import { liveLightFieldsContext } from '../lightfield/live.svelte'
import { STILL } from '../media/playing.svelte'
import type { CodeElement } from '../types'
import { codeClockContext } from './context'
import { createCode } from './model'
import type { CodeInit } from './protocol'
import { trustScript } from './trust.svelte'
import { codeClock, codeErrors } from './ui.svelte'

const runs = vi.hoisted(() => ({
  started: [] as { frame: HTMLIFrameElement; init: CodeInit }[],
  renders: [] as number[],
  captures: [] as number[],
  posters: [] as string[],
  closed: 0,
  /** the watchdog's stop, as the real runner reports it */
  stop: null as string | null,
}))
vi.mock('./runner', () => ({
  startCode: (
    frame: HTMLIFrameElement,
    init: CodeInit,
    opts: { onError?: (message: string) => void } = {},
  ) => {
    runs.started.push({ frame, init })
    const stop = runs.stop
    if (stop) queueMicrotask(() => opts.onError?.(stop))
    return {
      ready: stop ? Promise.reject(new Error(stop)) : Promise.resolve(),
      render: async (t: number) => void runs.renders.push(t),
      capture: async (t: number) => (runs.captures.push(t), {}),
      resize: () => {},
      pointer: () => {},
      close: () => void runs.closed++,
    }
  },
}))
// the poster's capture is the runner's; what it is stored as is poster.test.ts's
vi.mock('./poster', async (actual) => ({
  ...(await actual<typeof import('./poster')>()),
  drawPoster: async (
    el: CodeElement,
    _digest: string,
    capture: (t: number) => Promise<unknown>,
  ) => {
    await capture(el.posterTime ?? 0)
    runs.posters.push(el.id)
  },
}))

const POSTER = 'data:image/webp;base64,AAAA'
const code = (fields: Partial<CodeElement> = {}): CodeElement => ({
  ...createCode({ width: 400, height: 300 }),
  id: 'c',
  posterTime: 2,
  ...fields,
})

const apps: ReturnType<typeof mount>[] = []
beforeEach(() => localStorage.clear())
afterEach(() => {
  for (const app of apps.splice(0)) void unmount(app)
  document.body.replaceChildren()
  runs.started.length = 0
  runs.renders.length = 0
  runs.closed = 0
  runs.captures.length = 0
  runs.posters.length = 0
  runs.stop = null
  codeClock.at = null
  codeClock.playing = false
})

function draw(el: CodeElement, context: Map<unknown, unknown>) {
  const host = document.body.appendChild(document.createElement('div'))
  apps.push(mount(ElementNode, { target: host, props: { el }, context }))
  flushSync()
  return host
}

const stateOf = (host: HTMLElement) =>
  host.querySelector<HTMLElement>('[data-code]')?.dataset.codeState

describe('a code element', () => {
  it('a trusted code element runs in a frame that takes no pointer events', async () => {
    const el = code()
    await trustScript(el.src)
    const host = draw(el, embedLiveContext('canvas'))
    await vi.waitFor(() => expect(runs.started).toHaveLength(1))
    const frame = host.querySelector<HTMLIFrameElement>('iframe[data-code-frame]')!
    expect(runs.started[0]!.frame).toBe(frame)
    expect(frame.style.pointerEvents).toBe('none')
    expect(runs.started[0]!.init).toMatchObject({
      runtime: 'canvas2d',
      params: { speed: 1 },
      width: 400,
    })
    // at rest on the editing canvas: its poster time
    await vi.waitFor(() => expect(runs.renders).toEqual([2]))
    await vi.waitFor(() => expect(stateOf(host)).toBe('running'))
    // the element itself takes the pointer, never the frame
    expect(host.querySelector('[data-el-id="c"]')).not.toBeNull()
  })

  it('an untrusted code element shows its poster and does not start', async () => {
    const host = draw(code({ poster: POSTER }), embedLiveContext('canvas'))
    await vi.waitFor(() => expect(stateOf(host)).toBe('untrusted'))
    expect(host.querySelector<HTMLImageElement>('img')?.getAttribute('src')).toBe(POSTER)
    expect(host.querySelector('iframe')).toBeNull()
    expect(runs.started).toEqual([])
  })

  it('code the watchdog stopped shows its poster and its error', async () => {
    const el = code({ poster: POSTER })
    await trustScript(el.src)
    runs.stop = 'The code stopped responding'
    const host = draw(el, embedLiveContext('canvas'))
    await vi.waitFor(() => expect(stateOf(host)).toBe('error'))
    expect(host.querySelector<HTMLImageElement>('img')?.getAttribute('src')).toBe(POSTER)
    expect(codeErrors.c).toBe('The code stopped responding')
    expect(runs.renders).toEqual([])
  })

  it('a still page shows the poster', async () => {
    const el = code({ poster: POSTER })
    await trustScript(el.src)
    for (const context of [new Map([[STILL, true]]), new Map()]) {
      const host = draw(el, context)
      expect(host.querySelector('[data-code]')).toBeNull()
      expect(host.querySelector<HTMLImageElement>('img')?.getAttribute('src')).toBe(POSTER)
    }
    // without a poster: the stand-in box
    const host = draw(code(), new Map([[STILL, true]]))
    expect(host.textContent).toContain('Code')
    expect(runs.started).toEqual([])
  })

  it('a trusted element on the editing canvas draws its stale poster', async () => {
    const el = code({ poster: POSTER, posterOf: 'another' })
    await trustScript(el.src)
    draw(el, embedLiveContext('canvas'))
    await vi.waitFor(() => expect(runs.posters).toEqual(['c']), { timeout: 3000 })
    expect(runs.captures).toEqual([2])
    // the moment at rest is drawn again after the capture
    await vi.waitFor(() => expect(runs.renders).toEqual([2, 2]))
  })

  it('the show never draws a poster', async () => {
    const el = code()
    await trustScript(el.src)
    draw(el, liveLightFieldsContext('reduced'))
    await vi.waitFor(() => expect(runs.renders).toEqual([2]))
    await new Promise((done) => setTimeout(done, 800))
    expect(runs.captures).toEqual([])
  })

  it('the stage clock seeks the code', async () => {
    const el = code()
    await trustScript(el.src)
    // any reactive value stands in for the stage's time: here the canvas clock's
    codeClock.at = 1.5
    draw(el, codeClockContext({ time: () => codeClock.at ?? 0 }))
    await vi.waitFor(() => expect(runs.renders).toEqual([1.5]))
    codeClock.at = 4
    flushSync()
    await vi.waitFor(() => expect(runs.renders).toEqual([1.5, 4]))
  })
})
