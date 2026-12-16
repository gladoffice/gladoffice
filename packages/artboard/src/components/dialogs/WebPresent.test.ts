// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Present for websites and apps (docs/spec/editors.md, Website & App design › Present).
import { flushSync, mount, unmount } from 'svelte'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { PresentedExport } from '../../export/html/present'
import type { ColorScheme, DocKind } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { ui } from '../uiState.svelte'
import WebPresent from './WebPresent.svelte'
import { clearToast, lastToast } from '../../../dev/src/toasts'

const build = vi.hoisted(() => ({
  next: null as null | (() => Promise<PresentedExport>),
  calls: [] as { kind: string }[],
}))

vi.mock('../../export/html/present', () => ({
  buildPresentedExport: (_doc: unknown, kind: string) => {
    build.calls.push({ kind })
    return build.next!()
  },
  // an app's arrival query goes onto the page as it is (docs/spec/motion.md, 9.12)
  arriving: (html: string) => html,
}))

const PAGES = ['index.html', 'menu.html', 'visit.html']
const shown = (pages = PAGES): PresentedExport => ({
  pages,
  page: (file) => (pages.includes(file) ? `<!doctype html><title>${file}</title>` : null),
})

const SET = {
  ground: '#ffffff',
  surface: '#f4f4f4',
  text: '#111111',
  muted: '#555555',
  primary: '#2255cc',
  accent: '#cc5522',
  accent2: '#22aa66',
  line: '#dddddd',
}
const SCHEME: ColorScheme = { light: SET, dark: { ...SET, ground: '#111111', text: '#ffffff' } }

function open(
  kind: DocKind,
  { at = 0, width = 1440, height = 900, scheme = undefined as ColorScheme | undefined } = {},
) {
  const doc = {
    ...createDocument({ width, height }),
    kind,
    ...(scheme ? { colorScheme: scheme } : {}),
  }
  doc.pages = [createPage(), createPage(), createPage()]
  editor.loadDoc(doc)
  editor.setPageIndex(at)
  ui.presenting = true
  const app = mount(WebPresent, {
    target: document.body.appendChild(document.createElement('div')),
  })
  flushSync()
  return app
}

const frame = () => document.querySelector<HTMLIFrameElement>('[data-web-present-frame]')

/** the frame page's message to the editor */
function fromFrame(data: unknown, from = frame()!) {
  window.dispatchEvent(
    new MessageEvent('message', { data, source: from.contentWindow, origin: 'null' }),
  )
  flushSync()
}

/** the frame is up: it asks for its page, and the editor posts it */
function ready(extra: Record<string, unknown> = {}): unknown {
  const post = vi.spyOn(frame()!.contentWindow!, 'postMessage')
  fromFrame({ type: 'gladoffice-present-ready', ...extra })
  return post.mock.calls[0]?.[0]
}

const control = (name: string) =>
  document.querySelector<HTMLButtonElement>(`[data-web-present-${name}]`)
const click = (el: Element) => {
  ;(el as HTMLElement).click()
  flushSync()
}
/** a pointer drag on a handle, from (0, 0) by (dx, dy) */
function drag(handle: Element, dx: number, dy: number) {
  const at = (type: string, x: number, y: number) =>
    handle.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: y, bubbles: true }))
  at('pointerdown', 0, 0)
  at('pointermove', dx, dy)
  at('pointerup', dx, dy)
  flushSync()
}
const shownSize = () => {
  const box = document.querySelector<HTMLElement>('[data-web-present-box]')!
  return [parseFloat(box.style.width), parseFloat(box.style.height)]
}

afterEach(() => {
  ui.presenting = false
  build.next = null
  build.calls = []
  clearToast()
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

describe('Present for websites and apps', () => {
  it('presenting a website starts on the current page and Esc in the page leaves on the same page', async () => {
    build.next = async () => shown()
    const app = open('site', { at: 1 })
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    expect(build.calls).toEqual([{ kind: 'site' }])
    const el = frame()!
    expect(el.getAttribute('sandbox')).toBe('allow-scripts')
    // on the content origin, never the app's (docs/spec/architecture.md, Outside content)
    expect(el.src).toMatch(/^http:\/\/localhost:\d+\/present\.html$/)
    expect(document.querySelector('[data-web-present]')?.getAttribute('data-web-present')).toBe(
      'site',
    )
    expect(ready()).toEqual({
      type: 'gladoffice-present-page',
      html: '<!doctype html><title>menu.html</title>',
    })
    // the keyboard is in the page
    expect(document.activeElement).toBe(el)
    // a message from anywhere else is not the page's
    window.dispatchEvent(
      new MessageEvent('message', { data: { type: 'gladoffice-present-escape' }, source: window }),
    )
    expect(ui.presenting).toBe(true)
    fromFrame({ type: 'gladoffice-present-escape' })
    expect(ui.presenting).toBe(false)
    expect(editor.pageIndex).toBe(1)
    void unmount(app)
  })

  it('a forged ready from another window or another origin gets no page', async () => {
    build.next = async () => shown()
    const app = open('site')
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    const post = vi.spyOn(frame()!.contentWindow!, 'postMessage')
    const forged = (source: MessageEventSource | null, origin: string) => {
      window.dispatchEvent(
        new MessageEvent('message', {
          data: { type: 'gladoffice-present-ready' },
          source,
          origin,
        }),
      )
      flushSync()
    }
    forged(window, 'null')
    // the frame itself, navigated off the sandboxed page to a real origin
    forged(frame()!.contentWindow, 'https://attacker.example')
    forged(frame()!.contentWindow, location.origin)
    expect(post).not.toHaveBeenCalled()
    fromFrame({ type: 'gladoffice-present-ready' })
    expect(post).toHaveBeenCalledOnce()
    void unmount(app)
  })

  it('a link to another page opens it and a web link opens a new tab', async () => {
    build.next = async () => shown()
    const opened = vi.spyOn(window, 'open').mockReturnValue(null)
    const app = open('site')
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    ready()
    const first = frame()!
    fromFrame({ type: 'gladoffice-present-link', href: 'visit.html' })
    // a fresh frame, as a browser loads a fresh document
    expect(frame()).not.toBe(first)
    expect(frame()!.getAttribute('data-web-present-frame')).toBe('visit.html')
    expect(ready()).toEqual({
      type: 'gladoffice-present-page',
      html: '<!doctype html><title>visit.html</title>',
    })
    fromFrame({ type: 'gladoffice-present-link', href: 'https://example.com/shop' })
    expect(opened).toHaveBeenCalledWith('https://example.com/shop', '_blank', 'noopener')
    // anything else goes nowhere
    fromFrame({ type: 'gladoffice-present-link', href: 'javascript:alert(1)' })
    fromFrame({ type: 'gladoffice-present-link', href: 'elsewhere.html' })
    expect(opened).toHaveBeenCalledTimes(1)
    expect(frame()!.getAttribute('data-web-present-frame')).toBe('visit.html')
    expect(ui.presenting).toBe(true)
    void unmount(app)
  })

  it("a page's big files go with it, for the frame to make blob URLs of", async () => {
    const files = new Map([['gladoffice-file:0:', new Blob(['clip'], { type: 'video/mp4' })]])
    build.next = async () => ({ ...shown(), files })
    const app = open('site')
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    expect(ready()).toEqual({
      type: 'gladoffice-present-page',
      html: '<!doctype html><title>index.html</title>',
      files,
    })
    void unmount(app)
  })

  it('leaving selects the page last shown', async () => {
    build.next = async () => shown()
    const app = open('site')
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    ready()
    fromFrame({ type: 'gladoffice-present-link', href: 'visit.html' })
    ready()
    fromFrame({ type: 'gladoffice-present-escape' })
    expect(ui.presenting).toBe(false)
    expect(editor.pageIndex).toBe(2)
    void unmount(app)
  })

  it('an app is shown phone-sized, centred and scaled to fit', async () => {
    build.next = async () => shown(['screen-1-home.html', 'screen-2-run.html'])
    const app = open('app', { width: 390, height: 844 })
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    expect(build.calls).toEqual([{ kind: 'app' }])
    const k = Math.min((innerWidth - 48) / 390, (innerHeight - 48) / 844)
    const phone = document.querySelector<HTMLElement>('[data-web-present-phone]')!
    expect(parseFloat(phone.style.width)).toBeCloseTo(390 * k, 3)
    expect(parseFloat(phone.style.height)).toBeCloseTo(844 * k, 3)
    // centred by its .phone-stage parent (flex, centred on both axes)
    expect(phone.parentElement?.className).toContain('phone-stage')
    expect(frame()!.style.width).toBe('390px')
    expect(frame()!.style.height).toBe('844px')
    expect(frame()!.style.transform).toBe(`scale(${k})`)
    expect(ready()).toMatchObject({ html: '<!doctype html><title>screen-1-home.html</title>' })
    void unmount(app)
  })

  it('the spinner shows only when building takes longer than 200 ms, and until the page shows', async () => {
    let finish!: (s: PresentedExport) => void
    build.next = () => new Promise((done) => (finish = done))
    const app = open('site')
    const wait = document.querySelector('[data-web-present-wait]')!
    expect(wait.classList).toContain('artboard-wait')
    // hidden for its first 200 ms by an opacity animation, which runs off the main thread
    const css = readFileSync(resolve(__dirname, '../../editor.css'), 'utf8')
    expect(css).toMatch(
      /\.artboard-wait \{\s*animation: artboard-wait [\d.]+s ease-out 0\.2s both;/,
    )
    await vi.waitFor(() => expect(build.calls).toHaveLength(1))
    finish(shown())
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    // the page is written, then shows complete, at once: the spinner stays till it says so
    // (editors/website-app.md, Reveal)
    ready()
    expect(document.querySelector('[data-web-present-wait]')).not.toBeNull()
    expect(frame()!.classList).toContain('page-waiting')
    fromFrame({ type: 'gladoffice-present-shown' })
    expect(document.querySelector('[data-web-present-wait]')).toBeNull()
    expect(frame()!.classList).not.toContain('page-waiting')
    // another page of the site waits again
    fromFrame({ type: 'gladoffice-present-link', href: 'menu.html' })
    expect(document.querySelector('[data-web-present-wait]')).not.toBeNull()
    void unmount(app)
  })

  it('a failed build leaves Present and says so', async () => {
    build.next = async () => {
      throw new Error('no fonts')
    }
    const app = open('site', { at: 2 })
    await vi.waitFor(() => expect(ui.presenting).toBe(false))
    expect(lastToast()?.text).toBe('Export failed: no fonts')
    expect(editor.pageIndex).toBe(2)
    void unmount(app)
  })

  it('Esc on the exit button leaves too', async () => {
    build.next = async () => shown()
    const app = open('site')
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    const exit = document.querySelector<HTMLButtonElement>('[data-web-present-exit]')!
    expect(exit.getAttribute('aria-label')).toBe('Exit presentation')
    exit.focus()
    exit.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(ui.presenting).toBe(false)
    void unmount(app)
  })

  it('the controls are theme, full screen and exit, in that order', async () => {
    build.next = async () => shown()
    const app = open('site', { scheme: SCHEME })
    await vi.waitFor(() => expect(control('theme')).not.toBeNull())
    const row = document.querySelector('[data-web-present-controls]')!
    const order = Array.from(row.querySelectorAll('button')).map((b) =>
      ['theme', 'mode', 'exit'].find((n) => b.hasAttribute(`data-web-present-${n}`)),
    )
    expect(order).toEqual(['theme', 'mode', 'exit'])
    for (const b of row.querySelectorAll('button')) {
      expect(b.getAttribute('aria-label')).toBeTruthy()
      expect(b.getAttribute('title')).toBeTruthy()
      // .control: a pointer cursor and a focus ring
      expect(b.className).toContain('control')
    }
    expect(control('theme')!.getAttribute('aria-label')).toBe('Switch between light and dark')
    expect(control('mode')!.getAttribute('aria-label')).toBe('Show in a window')
    // an app has the exit button only
    void unmount(app)
    document.body.replaceChildren()
    build.next = async () => shown(['screen-1-home.html'])
    const phone = open('app', { width: 390, height: 844, scheme: SCHEME })
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    expect(control('theme')).toBeNull()
    expect(control('mode')).toBeNull()
    expect(control('exit')).not.toBeNull()
    void unmount(phone)
  })

  it("the theme button switches the page's look without reloading and keeps it on the next page", async () => {
    build.next = async () => shown()
    const app = open('site', { scheme: SCHEME })
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    // the frame says the system's scheme as it sees it; the page starts on it
    expect(ready({ dark: false })).toEqual({
      type: 'gladoffice-present-page',
      html: '<!doctype html><title>index.html</title>',
    })
    const theme = control('theme')!
    expect(theme.getAttribute('data-web-present-theme')).toBe('light')
    const first = frame()!
    const post = vi.spyOn(first.contentWindow!, 'postMessage')
    click(theme)
    // the same frame: nothing reloads
    expect(frame()).toBe(first)
    expect(post).toHaveBeenCalledWith({ type: 'gladoffice-present-theme', theme: 'dark' }, '*')
    expect(theme.getAttribute('data-web-present-theme')).toBe('dark')
    // the next page opens in the chosen look
    fromFrame({ type: 'gladoffice-present-link', href: 'visit.html' })
    expect(ready({ dark: false })).toEqual({
      type: 'gladoffice-present-page',
      html: '<!doctype html><title>visit.html</title>',
      theme: 'dark',
    })
    // the page's own toggle switches it too, and the button follows
    fromFrame({ type: 'gladoffice-present-theme', theme: 'light' })
    expect(control('theme')!.getAttribute('data-web-present-theme')).toBe('light')
    // the document never changes
    expect(editor.doc.colorScheme).toEqual(SCHEME)
    void unmount(app)
  })

  it('a website without two schemes has no theme button', async () => {
    build.next = async () => shown()
    const app = open('site')
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    expect(control('theme')).toBeNull()
    expect(control('mode')).not.toBeNull()
    void unmount(app)
  })

  it('the window button leaves full screen without leaving Present', async () => {
    const request = vi.fn(async () => undefined)
    const leave = vi.fn(async () => undefined)
    Object.defineProperty(HTMLElement.prototype, 'requestFullscreen', {
      value: request,
      configurable: true,
    })
    Object.defineProperty(document, 'exitFullscreen', { value: leave, configurable: true })
    let full: Element | null = null
    Object.defineProperty(document, 'fullscreenElement', { get: () => full, configurable: true })
    try {
      build.next = async () => shown()
      const app = open('site')
      await vi.waitFor(() => expect(frame()).not.toBeNull())
      expect(request).toHaveBeenCalledTimes(1)
      full = document.querySelector('[data-web-present]')
      const mode = control('mode')!
      expect(mode.getAttribute('data-web-present-mode')).toBe('full')
      expect(document.querySelector('[data-web-present-size]')).toBeNull()
      const first = frame()!
      click(mode)
      expect(leave).toHaveBeenCalledTimes(1)
      full = null
      document.dispatchEvent(new Event('fullscreenchange'))
      flushSync()
      expect(ui.presenting).toBe(true)
      expect(mode.getAttribute('data-web-present-mode')).toBe('window')
      expect(mode.getAttribute('aria-label')).toBe('Show full screen')
      // the same page, in a frame centred above the controls: 1280 × 800 at most what fits
      expect(frame()).toBe(first)
      const fits = [innerWidth - 48, innerHeight - 24 - 72]
      expect(shownSize()).toEqual([Math.min(1280, fits[0]!), Math.min(800, fits[1]!)])
      expect(document.querySelector('[data-web-present-size]')?.textContent).toBe(
        `${Math.min(1280, fits[0]!)} × ${Math.min(800, fits[1]!)}`,
      )
      // back to full screen
      click(mode)
      expect(request).toHaveBeenCalledTimes(2)
      full = document.querySelector('[data-web-present]')
      document.dispatchEvent(new Event('fullscreenchange'))
      expect(mode.getAttribute('data-web-present-mode')).toBe('full')
      // the browser's own Esc leaves full screen, and Present with it
      full = null
      document.dispatchEvent(new Event('fullscreenchange'))
      flushSync()
      expect(ui.presenting).toBe(false)
      void unmount(app)
    } finally {
      delete (HTMLElement.prototype as { requestFullscreen?: unknown }).requestFullscreen
      delete (document as { exitFullscreen?: unknown }).exitFullscreen
      delete (document as { fullscreenElement?: unknown }).fullscreenElement
    }
  })

  it("the window's edges resize it by drag and by arrow keys within its limits", async () => {
    build.next = async () => shown()
    const app = open('site')
    await vi.waitFor(() => expect(frame()).not.toBeNull())
    click(control('mode')!)
    const [w0, h0] = shownSize() as [number, number]
    const width = document.querySelector<HTMLElement>('[data-web-present-width]')!
    const height = document.querySelector<HTMLElement>('[data-web-present-height]')!
    const corner = document.querySelector<HTMLElement>('[data-web-present-corner]')!
    expect(width.getAttribute('role')).toBe('slider')
    expect(width.tabIndex).toBe(0)
    expect(width.style.cursor).toBe('ew-resize')
    expect(height.getAttribute('role')).toBe('slider')
    expect(height.style.cursor).toBe('ns-resize')
    expect(corner.style.cursor).toBe('nwse-resize')
    expect(width.getAttribute('aria-valuenow')).toBe(String(w0))
    // centred: an edge changes the size by twice its travel
    drag(width, -50, 0)
    expect(shownSize()).toEqual([w0 - 100, h0])
    drag(height, 0, -40)
    expect(shownSize()).toEqual([w0 - 100, h0 - 80])
    drag(corner, 20, 10)
    expect(shownSize()).toEqual([w0 - 60, h0 - 60])
    const key = (el: HTMLElement, k: string, shiftKey = false) => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key: k, shiftKey, bubbles: true }))
      flushSync()
    }
    key(width, 'ArrowLeft')
    expect(shownSize()[0]).toBe(w0 - 70)
    key(width, 'ArrowLeft', true)
    expect(shownSize()[0]).toBe(w0 - 170)
    key(width, 'ArrowRight')
    expect(shownSize()[0]).toBe(w0 - 160)
    key(height, 'ArrowUp')
    expect(shownSize()[1]).toBe(h0 - 50)
    // limits: 320 px up to what fits
    key(width, 'Home')
    key(height, 'Home')
    expect(shownSize()).toEqual([320, 320])
    drag(width, -500, 0)
    expect(shownSize()[0]).toBe(320)
    key(width, 'End')
    key(height, 'End')
    expect(shownSize()).toEqual([innerWidth - 48, innerHeight - 24 - 72])
    drag(corner, 500, 500)
    expect(shownSize()).toEqual([innerWidth - 48, innerHeight - 24 - 72])
    expect(ui.presenting).toBe(true)
    void unmount(app)
  })

  it('a phone-width window has no window button', async () => {
    const wide = innerWidth
    Object.defineProperty(window, 'innerWidth', { value: 400, configurable: true })
    try {
      build.next = async () => shown()
      const app = open('site', { scheme: SCHEME })
      await vi.waitFor(() => expect(frame()).not.toBeNull())
      expect(control('mode')).toBeNull()
      expect(control('theme')).not.toBeNull()
      expect(document.querySelector('[data-web-present-box]')?.getAttribute('style')).toContain(
        'width: 100%',
      )
      void unmount(app)
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: wide, configurable: true })
    }
  })
})
