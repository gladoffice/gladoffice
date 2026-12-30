// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Presenter view's own controls (docs/spec/editors/presentation.md, Presenter view): the
// presenter window's slide buttons, filmstrip, timer, notes' text size and show tools; the
// audience page's keys, F for full screen there, Esc, End show, and the presenter window
// closed or blocked.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import { createDocument, createImage, createPage, createShape } from '../../utils/factory'
import { locale } from '../../i18n/locale.svelte'
import type { ElementLink, ImageElement } from '../../types'
import { finishDialog, overlays } from '../overlays.svelte'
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
let presenter: Window
let closed: ReturnType<typeof vi.fn>
let open: ReturnType<typeof vi.spyOn>

const presenterWindow = () => {
  const frame = document.body.appendChild(document.createElement('iframe'))
  const win = frame.contentWindow!
  closed = vi.fn()
  Object.assign(win, { close: closed })
  return win
}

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
  presenter = presenterWindow()
  open = vi.spyOn(window, 'open').mockReturnValue(presenter)
})
afterEach(() => {
  if (app) void unmount(app)
  app = null
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  ui.presenter = false
  Reflect.deleteProperty(document, 'fullscreenElement')
  document.body.replaceChildren()
})

const settle = async () => {
  await Promise.resolve()
  await Promise.resolve()
  flushSync()
}
const start = async () => {
  app = mount(PresenterView, { target: document.body.appendChild(document.createElement('div')) })
  flushSync()
  await settle()
}
const console_ = () => presenter.document.querySelector<HTMLElement>('[data-presenter]')!
const shownIndex = () => document.querySelector('[data-audience-slide]')!.getAttribute('data-index')
const press = (el: Element | null) => {
  ;(el as HTMLElement).click()
  flushSync()
}
const byLabel = (label: string) =>
  console_().querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!
const reopen = () => document.querySelector<HTMLButtonElement>('[data-open-presenter]')

describe('presenter view controls', () => {
  it('the audience page shows the slides and the presenter window the notes', async () => {
    await start()
    expect(document.querySelector('[data-presenter-audience] [data-audience-slide]')).not.toBeNull()
    expect(document.querySelector('[data-presenter]')).toBeNull()
    expect(console_().textContent).toContain('Notes 1')
    expect(presenter.document.querySelector('[data-audience-slide]')).toBeNull()
    // the presenter window is there: no button to open it
    expect(reopen()).toBeNull()
  })

  it('Alt+F5 from a custom show starts presenter view at the slide on show', async () => {
    const ids = editor.doc.pages.map((p) => p.id)
    editor.mapDocument(
      (d) => (d.customShows = [{ id: 'cs', name: 'Two', pages: [ids[1]!, ids[3]!] }]),
      {
        noHistory: true,
      },
    )
    // Present left the editor on the show's second slide, the deck's fourth
    editor.setPageIndex(3)
    ui.customShow = 'cs'
    await start()
    expect(shownIndex()).toBe('3')
    // a slide outside the show: its first slide
    void unmount(app!)
    editor.setPageIndex(0)
    ui.presenter = true
    ui.customShow = 'cs'
    await start()
    expect(shownIndex()).toBe('1')
    ui.customShow = null
  })

  it('Tab on the audience page never reaches the editor behind it', async () => {
    const behind = document.body.appendChild(document.createElement('button'))
    await start()
    const tab = () => {
      const event = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
      behind.dispatchEvent(event)
      return event.defaultPrevented
    }
    // nothing to stop on while the presenter window is open
    expect(tab()).toBe(true)
    presenter.dispatchEvent(new Event('pagehide'))
    await settle()
    behind.focus()
    expect(tab()).toBe(true)
    expect(document.activeElement).toBe(reopen())
  })

  it('Previous page and Next page move both windows', async () => {
    await start()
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
  it('a looping presenter view goes from the last slide to the first', async () => {
    editor.mapDocument((d) => (d.show = { loop: true }), { noHistory: true })
    editor.setPageIndex(3)
    await start()
    expect(shownIndex()).toBe('3')
    // the next-slide preview is the first slide, and Next goes there in both windows
    expect(byLabel('Next page').disabled).toBe(false)
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('0')
    expect(console_().textContent).toContain('Notes 1')
  })

  it('a looping presenter view of one shown slide never says End of slides', async () => {
    editor.mapDocument(
      (d) => {
        d.show = { loop: true }
        d.pages.slice(1).forEach((p) => (p.hidden = true))
      },
      { noHistory: true },
    )
    await start()
    const preview = console_().querySelector('[data-next-slide]')!
    expect(preview.textContent).not.toContain('End of slides')
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('0')
  })

  it('a filmstrip slide shows that slide in both windows', async () => {
    await start()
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

  it('the timer counts, pauses and restarts from 0:00', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'] })
    try {
      await start()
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

  it("Smaller text and Larger text change the notes' size within 12 to 48 px", async () => {
    await start()
    const notes = () => console_().querySelector<HTMLElement>('.notes')!.style.fontSize
    expect(notes()).toBe('20px')
    press(byLabel('Larger text'))
    expect(notes()).toBe('22px')
    for (let i = 0; i < 30; i++) press(byLabel('Larger text'))
    expect(notes()).toBe('48px')
    for (let i = 0; i < 30; i++) press(byLabel('Smaller text'))
    expect(notes()).toBe('12px')
  })

  it("the tools' buttons blank the audience's screen and arm the pen there", async () => {
    await start()
    press(byLabel('Black screen'))
    expect(console_().querySelector('[data-show-screen="black"]')).not.toBeNull()
    expect(document.querySelector('[data-show-screen="black"]')).not.toBeNull()
    press(byLabel('Black screen'))
    expect(document.querySelector('[data-show-screen]')).toBeNull()
    press(byLabel('Pen'))
    expect(byLabel('Pen').getAttribute('aria-pressed')).toBe('true')
    // the pen does not turn the page with a key either; E is the pen's
    presenter.dispatchEvent(new KeyboardEvent('keydown', { key: 'e' }))
    flushSync()
    expect(shownIndex()).toBe('0')
    press(byLabel('Laser pointer'))
    expect(byLabel('Laser pointer').getAttribute('aria-pressed')).toBe('true')
    expect(byLabel('Pen').getAttribute('aria-pressed')).toBe('false')
    // B and W on the audience page blank it too
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'w' }))
    flushSync()
    expect(document.querySelector('[data-show-screen="white"]')).not.toBeNull()
  })

  it('the pen draws on the audience page too, and the presenter window shows the ink', async () => {
    await start()
    press(byLabel('Pen'))
    const ink = document.querySelector<SVGSVGElement>('[data-show-ink]')!
    ink.setPointerCapture = () => undefined
    ink.getBoundingClientRect = () => new DOMRect(0, 0, 100, 100)
    const pointer = (type: string, x: number) =>
      ink.dispatchEvent(
        new MouseEvent(type, { clientX: x, clientY: 10, bubbles: true, cancelable: true }),
      )
    const full = vi.fn(() => Promise.resolve())
    document.documentElement.requestFullscreen = full
    pointer('pointerdown', 10)
    pointer('pointermove', 50)
    pointer('pointerup', 50)
    pointer('click', 50)
    flushSync()
    expect(console_().querySelectorAll('[data-show-ink] path').length).toBeGreaterThan(0)
    // a stroke is no click: no full screen, no turned page
    expect(full).not.toHaveBeenCalled()
    expect(shownIndex()).toBe('0')
    Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
    // the end of the show asks to keep it
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    window.dispatchEvent(new KeyboardEvent('keyup', { key: 'Escape' }))
    await vi.waitFor(() => expect(overlays.dialog?.title).toBe('Keep your ink annotations?'))
    finishDialog('keep')
    await vi.waitFor(() =>
      expect(editor.doc.pages[0]!.elements.at(-1)).toMatchObject({ ink: true, name: 'Ink' }),
    )
  })

  it('F in the audience window asks for full screen there; other keys move the show', async () => {
    await start()
    const full = vi.fn(() => Promise.resolve())
    document.documentElement.requestFullscreen = full
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f' }))
    flushSync()
    expect(full).toHaveBeenCalledTimes(1)
    // the F place of a Russian layout; Ctrl+F there is the browser's
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'а', code: 'KeyF' }))
    expect(full).toHaveBeenCalledTimes(2)
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'а', code: 'KeyF', ctrlKey: true }))
    expect(full).toHaveBeenCalledTimes(2)
    expect(shownIndex()).toBe('0')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    expect(shownIndex()).toBe('1')
    Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
  })

  it('a click on the slides asks for full screen', async () => {
    await start()
    const full = vi.fn(() => Promise.resolve())
    document.documentElement.requestFullscreen = full
    press(document.querySelector('[data-audience-slide]'))
    expect(full).toHaveBeenCalledTimes(1)
    // the click goes full screen; it does not turn the page
    expect(shownIndex()).toBe('0')
    Reflect.deleteProperty(document.documentElement, 'requestFullscreen')
  })

  const fullScreenPage = () =>
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    })
  /** the first slide with one linked shape */
  const linked = (link: ElementLink) =>
    editor.mapDocument((d) => (d.pages[0]!.elements = [{ ...createShape({ id: 'link' }), link }]), {
      noHistory: true,
    })
  const theirLink = () => document.querySelector('[data-audience-slide] [data-el-id="link"]')
  const myLink = () => console_().querySelector('[data-presenter-slide] [data-el-id="link"]')

  // docs/spec/editors/presentation.md, Presenter view, Links
  it('a link in the presenter window goes to its slide in both windows', async () => {
    editor.mapDocument((d) => (d.pages[2]!.hidden = true), { noHistory: true })
    for (const [link, to] of [
      [{ page: editor.doc.pages[2]!.id }, '2'],
      [{ show: 'last' }, '3'],
      [{ show: 'next' }, '1'],
      [{ page: 'deleted' }, '0'],
    ] as [ElementLink, string][]) {
      linked(link)
      await start()
      // the pen draws over a link
      press(byLabel('Pen'))
      press(myLink())
      expect(shownIndex()).toBe('0')
      press(byLabel('Pen'))
      press(myLink())
      expect(shownIndex()).toBe(to)
      expect(console_().textContent).toContain(`Notes ${Number(to) + 1}`)
      void unmount(app!)
      app = null
    }
  })

  it('Return to zoom comes back to the zoom’s slide in both windows, also from the last slide', async () => {
    const zoomTo = (page: number, zoom: ImageElement['zoom']) =>
      editor.mapDocument(
        (d) => {
          d.pages[0]!.elements = [
            { ...createImage({ id: 'link' }), link: { page: d.pages[page]!.id }, zoom },
          ]
        },
        { noHistory: true },
      )
    const next = () => console_().querySelector('[data-next-slide]')!.textContent
    zoomTo(3, { kind: 'slide', return: true })
    await start()
    press(myLink())
    expect(shownIndex()).toBe('3')
    // the last slide, but the show goes back: the preview and the button know
    expect(next()).not.toContain('End of slides')
    expect(byLabel('Next page').disabled).toBe(false)
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('0')
    // once: the show then goes on as usual
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('1')
    void unmount(app!)
    app = null
    // without it the show goes on from the zoom's slide
    zoomTo(1, { kind: 'slide' })
    await start()
    press(myLink())
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('2')
  })

  it('a followed zoom zooms into its slide in both windows, a plain link does not', async () => {
    editor.mapDocument(
      (d) => {
        d.pages[2]!.transition = { effect: 'push', duration: 500 }
        const link = { page: d.pages[2]!.id }
        d.pages[0]!.elements = [
          { ...createImage({ id: 'link' }), link, zoom: { kind: 'slide', return: true } },
          { ...createShape({ id: 'plain' }), link },
        ]
      },
      { noHistory: true },
    )
    await start()
    const arrivals = () =>
      [document.querySelector('[data-audience-slide]')!, console_()].map((at) =>
        [...at.querySelectorAll<HTMLElement>('.artboard-tr')].map((n) => n.style.animation).join(),
      )
    press(myLink())
    for (const animation of arrivals()) expect(animation).toContain('artboard-tr-zoom 700ms')
    // back on the zoom's slide, a plain link comes in with the slide's own transition
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('0')
    press(console_().querySelector('[data-presenter-slide] [data-el-id="plain"]'))
    for (const animation of arrivals()) {
      expect(animation).toContain('500ms')
      expect(animation).not.toContain('artboard-tr-zoom')
    }
  })

  it('a click on an object plays its effect in both windows', async () => {
    editor.mapDocument(
      (d) => {
        d.pages[0]!.elements = [
          createShape({ id: 'question' }),
          createShape({
            id: 'answer',
            animation: {
              effect: 'fade',
              duration: 0,
              delay: 0,
              trigger: 'click',
              order: 1,
              clickOn: 'question',
            },
          }),
        ]
      },
      { noHistory: true },
    )
    await start()
    const hidden = () =>
      [document.querySelector('[data-audience-slide]')!, console_()].map((at) =>
        at
          .querySelector('[data-show-slide] [data-el-id="answer"]')!
          .classList.contains('artboard-anim-hidden'),
      )
    expect(hidden()).toEqual([true, true])
    press(console_().querySelector('[data-presenter-slide] [data-el-id="question"]'))
    await vi.waitFor(() => expect(hidden()).toEqual([false, false]))
    expect(shownIndex()).toBe('0')
    // on the next visit it waits for its click again
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('1')
    press(byLabel('Previous page'))
    expect(hidden()).toEqual([true, true])
  })

  it('a section zoom comes back after the section’s last shown slide', async () => {
    editor.mapDocument(
      (d) => {
        d.sections = [
          { id: 'a', name: 'A', start: d.pages[0]!.id },
          { id: 'b', name: 'B', start: d.pages[1]!.id },
        ]
        // the section's last slide is hidden: it ends at the one before
        d.pages[3]!.hidden = true
        d.pages[0]!.elements = [
          {
            ...createImage({ id: 'link' }),
            link: { page: d.pages[1]!.id },
            zoom: { kind: 'section', section: 'b', return: true },
          },
        ]
      },
      { noHistory: true },
    )
    await start()
    press(myLink())
    const seen = [shownIndex()]
    for (let i = 0; i < 2; i++) {
      press(byLabel('Next page'))
      seen.push(shownIndex())
    }
    expect(seen).toEqual(['1', '2', '0'])
  })

  it('Last Slide Viewed and End Show links work in the presenter window', async () => {
    linked({ show: 'last-viewed' })
    await start()
    press(myLink())
    expect(shownIndex()).toBe('0')
    for (const k of ['End', 'Home']) window.dispatchEvent(new KeyboardEvent('keydown', { key: k }))
    flushSync()
    expect(shownIndex()).toBe('0')
    press(myLink())
    expect(shownIndex()).toBe('3')
    void unmount(app!)
    app = null
    linked({ show: 'end' })
    await start()
    press(myLink())
    expect(ui.presenter).toBe(false)
  })

  it('a link on the audience page goes to its slide once it is full screen', async () => {
    linked({ show: 'last' })
    await start()
    press(theirLink())
    expect(shownIndex()).toBe('0')
    fullScreenPage()
    press(byLabel('Laser pointer'))
    press(theirLink())
    expect(shownIndex()).toBe('0')
    press(byLabel('Laser pointer'))
    press(theirLink())
    expect(shownIndex()).toBe('3')
  })

  it('a web link opens from the window clicked', async () => {
    linked({ url: 'https://example.com/' })
    await start()
    const theirs = vi.fn()
    Object.assign(presenter, { open: theirs })
    open.mockClear()
    press(myLink())
    expect(theirs).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener')
    expect(open).not.toHaveBeenCalled()
    fullScreenPage()
    press(theirLink())
    expect(open).toHaveBeenCalledWith('https://example.com/', '_blank', 'noopener')
    expect(shownIndex()).toBe('0')
  })

  it('the slides page takes the keys from a field that had the focus', async () => {
    const notes = document.body.appendChild(document.createElement('textarea'))
    notes.focus()
    await start()
    expect(document.activeElement).not.toBe(notes)
    document.activeElement!.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }),
    )
    flushSync()
    expect(shownIndex()).toBe('1')
    expect(notes.value).toBe('')
  })

  it('Esc puts the pen down first, and full screen left with the pen keeps the show', async () => {
    await start()
    const fullScreen = (on: boolean) => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: on ? document.documentElement : null,
      })
      document.dispatchEvent(new Event('fullscreenchange'))
      flushSync()
    }
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    // long after the presenter window opened
    const now = Date.now()
    vi.spyOn(Date, 'now').mockReturnValue(now + 10_000)
    press(byLabel('Pen'))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    expect(ui.presenter).toBe(true)
    expect(byLabel('Pen').getAttribute('aria-pressed')).toBe('false')
    // the browser took Esc in full screen: with the pen up, it only puts it down
    press(byLabel('Pen'))
    fullScreen(true)
    fullScreen(false)
    expect(ui.presenter).toBe(true)
    expect(byLabel('Pen').getAttribute('aria-pressed')).toBe('false')
    // without a tool, the same Esc ends the show
    fullScreen(true)
    fullScreen(false)
    expect(ui.presenter).toBe(false)
  })

  it('Esc soon after the slides went full screen in the window ends the show', async () => {
    const now = Date.now()
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now)
    await start()
    vi.spyOn(document, 'hasFocus').mockReturnValue(true)
    const fullScreen = (on: boolean) => {
      Object.defineProperty(document, 'fullscreenElement', {
        configurable: true,
        value: on ? document.documentElement : null,
      })
      document.dispatchEvent(new Event('fullscreenchange'))
      flushSync()
    }
    // the click on the slides, then the browser's Esc, within a second of the pop-up opening
    clock.mockReturnValue(now + 300)
    fullScreen(true)
    clock.mockReturnValue(now + 400)
    fullScreen(false)
    expect(ui.presenter).toBe(false)
  })

  it('a text being edited when presenter view starts keeps the presenter window open', async () => {
    editor.startTextEdit('typing')
    await start()
    expect(editor.editingTextId).toBeNull()
    expect(closed).not.toHaveBeenCalled()
    expect(console_().textContent).toContain('Notes 1')
    expect(reopen()).toBeNull()
  })

  it('a language switch keeps the presenter window open', async () => {
    await start()
    try {
      locale.current = 'fr'
      flushSync()
      await settle()
    } finally {
      locale.current = 'en'
      flushSync()
    }
    expect(closed).not.toHaveBeenCalled()
    expect(reopen()).toBeNull()
    press(byLabel('Next page'))
    expect(shownIndex()).toBe('1')
  })

  /** the page full screen, the browser lending it Escape (Keyboard Lock) */
  const lockedFullScreen = async () => {
    const kb = { lock: vi.fn(() => Promise.resolve()), unlock: vi.fn() }
    Object.defineProperty(navigator, 'keyboard', { configurable: true, value: kb })
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    })
    document.exitFullscreen = () => Promise.resolve()
    await start()
    await settle()
    return kb
  }
  const esc = (type: 'keydown' | 'keyup', repeat = false) => {
    window.dispatchEvent(new KeyboardEvent(type, { key: 'Escape', repeat, cancelable: true }))
    flushSync()
  }
  const cleanLock = () => {
    Reflect.deleteProperty(navigator, 'keyboard')
    Reflect.deleteProperty(document, 'exitFullscreen')
  }

  it('with Keyboard Lock a held Esc leaves full screen and the show goes on', async () => {
    try {
      const kb = await lockedFullScreen()
      // already full screen (Alt+F5 from Present): the lock is asked for at once
      expect(kb.lock).toHaveBeenCalledWith(['Escape'])
      vi.spyOn(document, 'hasFocus').mockReturnValue(true)
      vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000)
      esc('keydown')
      esc('keydown', true)
      expect(ui.presenter).toBe(true)
      // the browser leaves full screen while the key is held
      Object.defineProperty(document, 'fullscreenElement', { configurable: true, value: null })
      document.dispatchEvent(new Event('fullscreenchange'))
      flushSync()
      esc('keyup')
      expect(ui.presenter).toBe(true)
      expect(closed).not.toHaveBeenCalled()
    } finally {
      cleanLock()
    }
  })

  it('a short Esc under Keyboard Lock ends the show on its release', async () => {
    try {
      await lockedFullScreen()
      esc('keydown')
      expect(ui.presenter).toBe(true)
      esc('keyup')
      expect(ui.presenter).toBe(false)
    } finally {
      cleanLock()
    }
  })

  it('Esc on the audience page ends the show and closes the presenter window', async () => {
    await start()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    flushSync()
    expect(ui.presenter).toBe(false)
    expect(editor.pageIndex).toBe(1)
    void unmount(app!)
    app = null
    expect(closed).toHaveBeenCalled()
  })

  it('closing the presenter window leaves the show running, and Open presenter view brings it back', async () => {
    await start()
    presenter.dispatchEvent(new Event('pagehide'))
    flushSync()
    expect(ui.presenter).toBe(true)
    // the page's keys still drive the show
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    expect(shownIndex()).toBe('1')
    const button = reopen()!
    expect(button.textContent?.trim()).toBe('Open presenter view')
    const again = presenterWindow()
    open.mockReturnValue(again)
    presenter = again
    press(button)
    expect(console_().textContent).toContain('Notes 2')
    expect(reopen()).toBeNull()
  })

  it('with the pop-up blocked the show runs and Open presenter view opens it', async () => {
    open.mockReturnValue(null)
    await start()
    expect(shownIndex()).toBe('0')
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' }))
    flushSync()
    expect(shownIndex()).toBe('1')
    // a click on the button, which the browser lets open a pop-up
    open.mockReturnValue(presenter)
    press(reopen())
    expect(console_().textContent).toContain('Notes 2')
  })

  it('End show leaves presenter view on the slide shown', async () => {
    const exit = vi.fn(() => Promise.resolve())
    Object.defineProperty(document, 'fullscreenElement', {
      configurable: true,
      value: document.documentElement,
    })
    document.exitFullscreen = exit
    await start()
    press(byLabel('Next page'))
    press(byLabel('Next page'))
    const end = [...console_().querySelectorAll('button')].find(
      (b) => b.textContent!.trim() === 'End show',
    )!
    press(end)
    expect(ui.presenter).toBe(false)
    expect(editor.pageIndex).toBe(2)
    // and the page leaves full screen
    expect(exit).toHaveBeenCalledTimes(1)
    Reflect.deleteProperty(document, 'exitFullscreen')
  })
})
