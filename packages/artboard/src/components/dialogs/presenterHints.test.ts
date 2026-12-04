// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Full-screen hints of presenter view's audience page (docs/spec/editors/presentation.md,
// Presenter view).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createDocument, createPage } from '../../utils/factory'
import AudienceSlide from './AudienceSlide.svelte'

function deck() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage()]
  return doc
}
const target = () => document.body.appendChild(document.createElement('div'))
const hint = () => document.querySelector<HTMLElement>('[data-fullscreen-hint]')
const shown = () => hint()?.dataset.shown === 'true'
const audience = () =>
  mount(AudienceSlide, {
    target: target(),
    props: { show: { doc: deck(), index: 0, nav: 'forward', clicks: 0 }, onKey: () => {} },
  })

function setFullscreen(on: boolean) {
  Object.defineProperty(document, 'fullscreenElement', {
    configurable: true,
    value: on ? document.documentElement : null,
  })
  document.dispatchEvent(new Event('fullscreenchange'))
  flushSync()
}

beforeEach(() => vi.useFakeTimers())
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  setFullscreen(false)
  document.body.replaceChildren()
})

describe('presenter view hints', () => {
  it('the audience window hints at F for full screen and then fades it', () => {
    const app = audience()
    flushSync()
    expect(hint()?.textContent?.trim()).toBe('Click or press F for full screen')
    expect(shown()).toBe(true)
    vi.advanceTimersByTime(5000)
    flushSync()
    expect(shown()).toBe(false)
    void unmount(app)
  })

  it('the hint comes back when the pointer moves', () => {
    const app = audience()
    flushSync()
    vi.advanceTimersByTime(5000)
    flushSync()
    expect(shown()).toBe(false)
    window.dispatchEvent(new Event('pointermove'))
    flushSync()
    expect(shown()).toBe(true)
    vi.advanceTimersByTime(5000)
    flushSync()
    expect(shown()).toBe(false)
    void unmount(app)
  })

  it('full screen shows no hint', () => {
    const app = audience()
    flushSync()
    setFullscreen(true)
    expect(hint()).toBeNull()
    window.dispatchEvent(new Event('pointermove'))
    flushSync()
    expect(hint()).toBeNull()
    setFullscreen(false)
    expect(hint()).not.toBeNull()
    void unmount(app)
  })

  it('Open presenter view fades with the hint and stays in full screen', () => {
    const reopen = vi.fn()
    const app = mount(AudienceSlide, {
      target: target(),
      props: {
        show: { doc: deck(), index: 0, nav: 'forward', clicks: 0 },
        onKey: () => {},
        onPresenter: reopen,
      },
    })
    flushSync()
    setFullscreen(true)
    const button = () => document.querySelector<HTMLButtonElement>('[data-open-presenter]')!
    expect(button().dataset.shown).toBe('true')
    vi.advanceTimersByTime(5000)
    flushSync()
    expect(button().dataset.shown).toBe('false')
    window.dispatchEvent(new Event('pointermove'))
    flushSync()
    expect(button().dataset.shown).toBe('true')
    button().click()
    expect(reopen).toHaveBeenCalledTimes(1)
    void unmount(app)
  })
})
