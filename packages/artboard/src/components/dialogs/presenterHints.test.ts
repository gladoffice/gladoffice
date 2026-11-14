// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Full-screen hints of presenter view (docs/spec/editors.md, Slides: "Present shows the
// notes in a presenter view").
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import AudienceSlide from './AudienceSlide.svelte'
import PresenterView from './PresenterView.svelte'

function deck() {
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [createPage(), createPage()]
  return doc
}
const target = () => document.body.appendChild(document.createElement('div'))
const hint = () => document.querySelector<HTMLElement>('[data-fullscreen-hint]')
const shown = () => hint()?.dataset.shown === 'true'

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
  vi.unstubAllGlobals()
  setFullscreen(false)
  ui.presenter = false
  document.body.replaceChildren()
})

describe('presenter view hints', () => {
  it('the presenter view says how to put the audience window on the projector', () => {
    editor.loadDoc(deck())
    ui.presenter = true
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    )
    vi.spyOn(window, 'open').mockReturnValue(null)
    const app = mount(PresenterView, { target: target() })
    flushSync()
    const line = document.querySelector('[data-presenter-hint]')
    expect(line?.textContent).toBe(
      'Drag the audience window to the projector and press F there for full screen',
    )
    expect(line?.closest('button')).toBeNull()
    void unmount(app)
  })

  it('the audience window hints at F for full screen and then fades it', () => {
    const app = mount(AudienceSlide, {
      target: target(),
      props: {
        show: { doc: deck(), index: 0, nav: 'forward', clicks: 0 },
        win: window,
        onKey: () => {},
      },
    })
    flushSync()
    expect(hint()?.textContent?.trim()).toBe('Press F for full screen')
    expect(shown()).toBe(true)
    vi.advanceTimersByTime(5000)
    flushSync()
    expect(shown()).toBe(false)
    void unmount(app)
  })

  it('the hint comes back when the pointer moves', () => {
    const app = mount(AudienceSlide, {
      target: target(),
      props: {
        show: { doc: deck(), index: 0, nav: 'forward', clicks: 0 },
        win: window,
        onKey: () => {},
      },
    })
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
    const app = mount(AudienceSlide, {
      target: target(),
      props: {
        show: { doc: deck(), index: 0, nav: 'forward', clicks: 0 },
        win: window,
        onKey: () => {},
      },
    })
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
})
