// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Present for websites and apps (docs/spec/editors.md, Website & App design › Present).
import { flushSync, mount, unmount } from 'svelte'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { editor } from '../../store/editorStore.svelte'
import type { PresentedExport } from '../../export/html/present'
import type { DocKind } from '../../types'
import { createDocument, createPage } from '../../utils/factory'
import { overlays } from '../overlays.svelte'
import { ui } from '../uiState.svelte'
import WebPresent from './WebPresent.svelte'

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

function open(kind: DocKind, { at = 0, width = 1440, height = 900 } = {}) {
  const doc = { ...createDocument({ width, height }), kind }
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
  window.dispatchEvent(new MessageEvent('message', { data, source: from.contentWindow }))
  flushSync()
}

/** the frame is up: it asks for its page, and the editor posts it */
function ready(): unknown {
  const post = vi.spyOn(frame()!.contentWindow!, 'postMessage')
  fromFrame({ type: 'gladoffice-present-ready' })
  return post.mock.calls[0]?.[0]
}

afterEach(() => {
  ui.presenting = false
  build.next = null
  build.calls = []
  overlays.toast = null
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
    expect(el.src).toBe(new URL('web-present.html', document.baseURI).href)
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
    expect(phone.parentElement?.className).toContain('justify-center')
    expect(phone.parentElement?.className).toContain('items-center')
    expect(frame()!.style.width).toBe('390px')
    expect(frame()!.style.height).toBe('844px')
    expect(frame()!.style.transform).toBe(`scale(${k})`)
    expect(ready()).toMatchObject({ html: '<!doctype html><title>screen-1-home.html</title>' })
    void unmount(app)
  })

  it('the spinner shows only when building takes longer than 200 ms', async () => {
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
    expect(document.querySelector('[data-web-present-wait]')).toBeNull()
    void unmount(app)
  })

  it('a failed build leaves Present and says so', async () => {
    build.next = async () => {
      throw new Error('no fonts')
    }
    const app = open('site', { at: 2 })
    await vi.waitFor(() => expect(ui.presenting).toBe(false))
    expect(overlays.toast?.message).toBe('Export failed: no fonts')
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
})
