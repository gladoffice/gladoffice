// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Presenter view's own controls (docs/spec/editors.md, Presenter view): the slide buttons,
// the filmstrip, the timer, the notes' text size, the show tools reaching the audience
// window, F for full screen there, and End show.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import PresenterView from './PresenterView.svelte'

vi.mock('../../sound/player', () => ({
  createSoundPlayer: () => ({
    muted: false,
    play: () => undefined,
    prepare: () => undefined,
    close: () => undefined,
  }),
}))

let app: ReturnType<typeof mount> | null = null
let audience: Window

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  )
  const doc = { ...createDocument({ width: 1920, height: 1080 }), kind: 'deck' as const }
  doc.pages = [0, 1, 2, 3].map((i) => ({ ...createPage(), notes: `Notes ${i + 1}` }))
  editor.loadDoc(doc)
  editor.setPageIndex(0)
  ui.presenter = true
  const frame = document.body.appendChild(document.createElement('iframe'))
  audience = frame.contentWindow!
  Object.assign(audience, { close: () => undefined })
  vi.spyOn(window, 'open').mockReturnValue(audience)
})
afterEach(() => {
  if (app) void unmount(app)
  app = null
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ui.presenter = false
  document.body.replaceChildren()
})

const start = () => {
  app = mount(PresenterView, { target: document.body.appendChild(document.createElement('div')) })
  flushSync()
}
const console_ = () => document.querySelector<HTMLElement>('[data-presenter]')!
const shownIndex = () =>
  audience.document.querySelector('[data-audience-slide]')!.getAttribute('data-index')
const press = (el: Element | null) => {
  ;(el as HTMLElement).click()
  flushSync()
}
const byLabel = (label: string) =>
  console_().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!

describe('presenter view controls', () => {
  it('Previous page and Next page move both windows', () => {
    start()
    expect(byLabel('Previous page').disabled).toBe(true)
    press(byLabel('Next page'))
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('2')
    expect(console_().textContent).toContain('Notes 3')
    press(byLabel('Previous page'))
    expect(shownIndex()).toBe('1')
    expect(console_().textContent).toContain('Notes 2')
  })

  // docs/spec/editors/design-slide-tools.md, Present button and its menu
  it('a looping presenter view goes from the last slide to the first', () => {
    editor.mapDocument((d) => (d.show = { loop: true }), { noHistory: true })
    editor.setPageIndex(3)
    start()
    expect(shownIndex()).toBe('3')
    // the next-slide preview is the first slide, and Next goes there in both windows
    expect(byLabel('Next page').disabled).toBe(false)
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('0')
    expect(console_().textContent).toContain('Notes 1')
  })

  it('a looping presenter view of one shown slide never says End of slides', () => {
    editor.mapDocument(
      (d) => {
        d.show = { loop: true }
        d.pages.slice(1).forEach((p) => (p.hidden = true))
      },
      { noHistory: true },
    )
    start()
    const preview = console_().querySelector('[data-next-slide]')!
    expect(preview.textContent).not.toContain('End of slides')
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('0')
  })

  it('a filmstrip slide shows that slide in both windows', () => {
    start()
    press(console_().querySelector('[data-filmstrip] [aria-label="Slide 4 of 4"]'))
    expect(shownIndex()).toBe('3')
    expect(console_().textContent).toContain('Slide 4 of 4')
    expect(
      console_()
        .querySelector('[data-filmstrip] [aria-label="Slide 4 of 4"]')!
        .getAttribute('aria-current'),
    ).toBe('true')
    press(console_().querySelector('[data-filmstrip] [aria-label="Slide 2 of 4"]'))
    expect(shownIndex()).toBe('1')
  })

  it('the timer counts, pauses and restarts from 0:00', () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      start()
      const elapsed = () => console_().querySelector('[aria-label="Elapsed time"]')!.textContent
      vi.advanceTimersByTime(65_000)
      flushSync()
      expect(elapsed()).toBe('1:05')
      press(console_().querySelector('[data-timer-pause]'))
      vi.advanceTimersByTime(30_000)
      flushSync()
      expect(elapsed()).toBe('1:05')
      press(console_().querySelector('[data-timer-pause]'))
      const restart = [...console_().querySelectorAll('button')].find(
        (b) => b.textContent!.trim() === 'Restart timer',
      )!
      press(restart)
      expect(elapsed()).toBe('0:00')
      vi.advanceTimersByTime(3_000)
      flushSync()
      expect(elapsed()).toBe('0:03')
    } finally {
      vi.useRealTimers()
    }
  })

  it("Smaller text and Larger text change the notes' size within 12 to 48 px", () => {
    start()
    const notes = () => console_().querySelector<HTMLElement>('.notes')!.style.fontSize
    expect(notes()).toBe('20px')
    press(byLabel('Larger text'))
    expect(notes()).toBe('22px')
    for (let i = 0; i < 30; i++) press(byLabel('Larger text'))
    expect(notes()).toBe('48px')
    for (let i = 0; i < 30; i++) press(byLabel('Smaller text'))
    expect(notes()).toBe('12px')
  })

  it("the tools' buttons blank the audience's screen and arm the pen there", () => {
    start()
    press(byLabel('Black screen'))
    expect(console_().querySelector('[data-show-screen="black"]')).not.toBeNull()
    expect(audience.document.querySelector('[data-show-screen="black"]')).not.toBeNull()
    press(byLabel('Black screen'))
    expect(audience.document.querySelector('[data-show-screen]')).toBeNull()
    press(byLabel('Pen'))
    expect(byLabel('Pen').getAttribute('aria-pressed')).toBe('true')
    // the pen does not turn the page with a key either; E is the pen's
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }))
    flushSync()
    expect(shownIndex()).toBe('0')
    press(byLabel('Laser pointer'))
    expect(byLabel('Laser pointer').getAttribute('aria-pressed')).toBe('true')
    expect(byLabel('Pen').getAttribute('aria-pressed')).toBe('false')
  })

  it('F in the audience window asks for full screen there; other keys move the show', () => {
    start()
    const full = vi.fn(() => Promise.resolve())
    audience.document.documentElement.requestFullscreen = full
    audience.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }))
    flushSync()
    expect(full).toHaveBeenCalledTimes(1)
    expect(shownIndex()).toBe('0')
    audience.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    expect(shownIndex()).toBe('1')
  })

  it('End show leaves presenter view on the slide shown', () => {
    start()
    press(byLabel('Next page'))
    press(byLabel('Next page'))
    const end = [...console_().querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'End show',
    )!
    press(end)
    expect(ui.presenter).toBe(false)
    expect(editor.pageIndex).toBe(2)
  })
})
