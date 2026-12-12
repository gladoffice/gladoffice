// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/code-layer.md, 7, Websites: the exported page's code runtime
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CodeInfo } from './protocol'

const calls: { frame: HTMLIFrameElement; renders: [number, CodeInfo?][] }[] = []
vi.mock('./runner', () => ({
  startCode: (
    frame: HTMLIFrameElement,
    _init: unknown,
    { load }: { load: (f: HTMLIFrameElement) => void },
  ) => {
    load(frame)
    const call = { frame, renders: [] as [number, CodeInfo?][] }
    calls.push(call)
    return {
      render: (t: number, info?: CodeInfo) => {
        call.renders.push([t, info])
        return Promise.resolve()
      },
      pointer: () => {},
    }
  },
}))
const { runSiteCode } = await import('./site')

let observed: ((entries: { isIntersecting: boolean }[]) => void)[] = []
beforeEach(() => {
  calls.length = 0
  observed = []
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) {
        observed.push(cb)
      }
      observe() {}
    },
  )
  vi.stubGlobal('requestAnimationFrame', () => 0)
  const init = { script: 'x', runtime: 'canvas2d', params: {}, seed: 1, width: 400, height: 200 }
  document.body.innerHTML = `<div data-el-id="c" data-code-run='${JSON.stringify({ init, posterTime: 3 })}'><img alt=""></div><div data-el-id="d" data-code-run="{bad"></div>`
})

describe('the code runtime of an exported page', () => {
  it('each element gets a sandboxed srcdoc frame under the code policy', () => {
    runSiteCode(document, false, '<p>frame</p>')
    expect(calls).toHaveLength(1)
    const frame = document.querySelector('[data-el-id="c"] iframe')!
    expect(frame).toBe(calls[0]!.frame)
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    expect(frame.getAttribute('srcdoc')).toBe('<p>frame</p>')
    expect(frame.getAttribute('aria-hidden')).toBe('true')
    // a damaged value runs nothing
    expect(document.querySelector('[data-el-id="d"] iframe')).toBeNull()
  })

  it('renders carry the scroll and the flight', async () => {
    Object.defineProperty(document.documentElement, 'scrollHeight', { value: 2000 })
    vi.stubGlobal('innerHeight', 1000)
    vi.stubGlobal('scrollY', 250)
    ;(window as { gladofficeFlight?: number }).gladofficeFlight = 0.5
    runSiteCode(document, false, '')
    expect(calls[0]!.renders).toEqual([])
    observed[0]!([{ isIntersecting: true }])
    await Promise.resolve()
    expect(calls[0]!.renders[0]![1]).toEqual({ scroll: 0.25, flight: 0.5 })
    // the poster hides once a frame is drawn
    expect(document.querySelector<HTMLElement>('[data-el-id="c"] img')!.style.visibility).toBe(
      'hidden',
    )
    delete (window as { gladofficeFlight?: number }).gladofficeFlight
  })

  it('a multipage single file starts each element once', () => {
    // each page section's script starts the code of its own section only
    const init = { script: 'x', runtime: 'canvas2d', params: {}, seed: 1, width: 10, height: 10 }
    const run = JSON.stringify({ init, posterTime: 0 }).replace(/'/g, '&#39;')
    document.body.innerHTML = [1, 2]
      .map(
        (n) =>
          `<section data-html-page><div data-el-id="e${n}" data-code-run='${run}'></div></section>`,
      )
      .join('')
    for (const section of document.querySelectorAll('[data-html-page]'))
      runSiteCode(section, false, '')
    expect(calls).toHaveLength(2)
    expect(document.querySelectorAll('iframe')).toHaveLength(2)
  })

  it('reduced motion renders the poster time once', async () => {
    runSiteCode(document, true, '')
    await Promise.resolve()
    expect(calls[0]!.renders.map(([t]) => t)).toEqual([3])
    expect(observed).toHaveLength(0)
  })
})
