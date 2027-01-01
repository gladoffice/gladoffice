// SPDX-License-Identifier: Apache-2.0
// The content origin (docs/spec/architecture.md, Outside content; config/usercontent.ts).
import { createHash } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runInNewContext } from 'node:vm'
import { JSDOM } from 'jsdom'
import { describe, expect, it, vi } from 'vitest'
import { headersForPath, parseStaticHeaders } from '../config/static-headers'
import {
  DESKTOP_APP_ORIGINS,
  codeFrameHash,
  codeWorkerScript,
  contentSite,
  writeContentSite,
  type ContentPage,
} from '../config/usercontent'
import {
  localAppOrigins,
  localContentOrigins,
  previewContentPage,
  usercontentSite,
} from '../config/usercontent-site'

const APP = 'https://gladoffice.com'
const site = contentSite([APP, ...DESKTOP_APP_ORIGINS])
const policyOf = (page: ContentPage) => {
  const policy = site.headers(site.pages[page], [APP])['Content-Security-Policy']!
  return new Map(
    policy.split(';').map((part) => {
      const [name, ...values] = part.trim().split(/\s+/)
      return [name!, values.join(' ')] as const
    }),
  )
}
const scriptsOf = (page: ContentPage) =>
  [...site.files[site.pages[page]]!.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]!)

describe('the content site', () => {
  it('every page keeps an opaque origin, is framed by the app only and runs only its own scripts', () => {
    for (const page of Object.keys(site.pages) as ContentPage[]) {
      const policy = policyOf(page)
      expect(policy.get('sandbox'), page).toMatch(/^allow-scripts\b/)
      expect(policy.get('sandbox'), page).not.toMatch(/allow-top-navigation/)
      // the one named exception keeps the content origin (html2canvas reads a child frame)
      if (page === 'html2docx')
        expect(policy.get('sandbox')).toBe('allow-scripts allow-same-origin')
      else expect(policy.get('sandbox'), page).not.toMatch(/allow-same-origin/)
      expect(policy.get('frame-ancestors'), page).toBe(APP)
      expect(policy.get('base-uri'), page).toBe("'none'")
      expect(policy.get('default-src'), page).toBe("'none'")
      // its scripts by hash; a page that runs inline scripts of its content lists none,
      // as a hash would turn 'unsafe-inline' off
      for (const script of scriptsOf(page)) {
        const hash = createHash('sha256').update(script).digest('base64')
        if (policy.get('script-src')!.includes("'unsafe-inline'"))
          expect(policy.get('script-src'), page).not.toContain("'sha256-")
        else expect(policy.get('script-src'), page).toContain(`'sha256-${hash}'`)
      }
      const headers = site.headers(site.pages[page], [APP])
      expect(headers['Cross-Origin-Resource-Policy'], page).toBe('cross-origin')
      expect(headers['Cache-Control'], page).toBe('public, max-age=31536000, immutable')
      // content-named, so a changed page is a new address
      expect(site.pages[page]).toMatch(new RegExp(`^${page}\\.[a-z0-9]{12}\\.html$`, 'i'))
    }
  })

  it('previews run no script of their own and load nothing; only an embed reaches other sites', () => {
    const show = policyOf('show')
    expect(show.get('script-src')).not.toMatch(/unsafe|https:|blob:/)
    for (const page of [
      'show',
      'present',
      'svg-run',
      'svg-record',
      'lottie',
      'measure-hyperframes',
    ] as const) {
      const policy = policyOf(page)
      policy.delete('frame-ancestors')
      expect([...policy.values()].join(' '), page).not.toMatch(/https?:/)
      expect(policy.get('connect-src') ?? "'none'", page).toBe("'none'")
      expect(site.headers(site.pages[page], [APP])['Cross-Origin-Embedder-Policy'], page).toBe(
        'require-corp',
      )
    }
    // an SVG's scripts run inline; lottie-web's expressions need eval, there alone
    expect(policyOf('svg-run').get('script-src')).toContain("'unsafe-inline'")
    expect(policyOf('lottie').get('script-src')).toContain("'unsafe-eval'")
    for (const page of ['show', 'embed', 'present', 'svg-run', 'measure-hyperframes'] as const)
      expect(policyOf(page).get('script-src'), page).not.toContain("'unsafe-eval'")
    // an embed loads its https scripts; Chromium frames it credentialless, so it is not isolated
    expect(policyOf('embed').get('script-src')).toContain('https:')
    expect(site.headers(site.pages.embed, [APP])['Cross-Origin-Embedder-Policy']).toBeUndefined()
  })

  it("the recorder's page relays one answer and runs the drawing only after the guard", () => {
    expect(policyOf('svg-record').get('require-trusted-types-for')).toBe("'script'")
    expect(policyOf('svg-record').get('connect-src')).toBe("'none'")
    const { window } = new JSDOM('<!doctype html><body></body>', {
      runScripts: 'outside-only',
      url: 'https://usercontent.gladoffice.com/page',
    })
    const sent: unknown[] = []
    const app = { postMessage: (message: unknown) => sent.push(message) }
    Object.assign(window, { app })
    for (const script of scriptsOf('svg-record'))
      window.eval(`(function (parent) {${script}\n})(app)`)
    const post = (source: unknown, origin: string, data: unknown) => {
      const event = new window.Event('message')
      Object.assign(event, { data })
      Object.defineProperties(event, { source: { value: source }, origin: { value: origin } })
      window.dispatchEvent(event)
    }
    const svg = '<svg><script>own()</script><rect SRCDOC ="x"/></svg>'
    post(app, APP, { type: 'gladoffice-content', svg })
    const frame = window.document.querySelector('iframe')!
    expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
    const inner = new JSDOM(frame.srcdoc).window.document
    expect(inner.scripts[0]!.text).toContain('delete window.RTCPeerConnection')
    // the drawing waits where nothing runs
    expect(inner.querySelectorAll('svg')).toHaveLength(0)
    const drawing = inner.querySelector('template')!.content
    expect(drawing.querySelector('script')!.textContent).toBe('own()')
    expect(drawing.querySelector('[srcdoc]')).toBeNull()
    const before = sent.length
    post(window, 'null', { type: 'someone else' })
    expect(sent).toHaveLength(before)
    post(frame.contentWindow, 'null', { type: 'gladoffice-svg-recorded' })
    expect(sent.slice(before)).toEqual([{ type: 'gladoffice-svg-recorded' }])
    window.close()
  })

  it("a file's own script is guarded before it runs", () => {
    // docs/spec/architecture.md, A file's own script: shown one frame further in, where our
    // guard is the first script and the file's markup frames nothing
    const shown = (page: 'svg-run' | 'lottie', data: Record<string, unknown>) => {
      const { window } = new JSDOM('<!doctype html><body></body>', {
        runScripts: 'outside-only',
        url: 'https://usercontent.gladoffice.com/page',
      })
      const parent = { postMessage: () => undefined }
      Object.assign(window, { fakeParent: parent })
      window.eval(`(function (parent) {${scriptsOf(page)[0]!}})(fakeParent)`)
      const event = new window.Event('message')
      Object.assign(event, { data: { type: 'gladoffice-content', ...data } })
      Object.defineProperties(event, { source: { value: parent }, origin: { value: APP } })
      window.dispatchEvent(event)
      const frame = window.document.querySelector('iframe')!
      expect(frame.getAttribute('sandbox')).toBe('allow-scripts')
      const inner = new JSDOM(frame.srcdoc).window.document
      window.close()
      return inner
    }
    for (const page of ['svg-run', 'lottie'] as const) {
      expect(policyOf(page).get('require-trusted-types-for')).toBe("'script'")
      expect(policyOf(page).get('trusted-types')).toBe('default')
    }
    const svg = shown('svg-run', {
      html: '<!doctype html><body><iframe SRCDOC\n="x"></iframe><p>srcdoc</p><script>own()</script></body>',
    })
    expect(svg.scripts[0]!.text).toContain('delete window.RTCPeerConnection')
    expect(svg.scripts[1]!.text).toBe('own()')
    expect(svg.querySelector('[srcdoc]')).toBeNull()
    expect(svg.querySelector('p')!.textContent).toBe('srcdoc')
    expect(svg.compatMode).toBe('CSS1Compat')
    // lottie-web, then the guard and the player, each by hash; the animation is data
    const animation = { nm: '</script><b>&"\\' }
    const lottie = shown('lottie', { animation })
    const [library, player, data, ...rest] = [...lottie.scripts].map((script) => script.text)
    expect(rest).toEqual([])
    expect(player).toContain('delete window.RTCPeerConnection')
    for (const script of [library!, player!])
      expect(policyOf('lottie').get('script-src')).toContain(
        `'sha256-${createHash('sha256').update(script).digest('base64')}'`,
      )
    expect(JSON.parse(data!)).toEqual(animation)
  })

  it('a page takes content only from the app that framed it', () => {
    const receiver = scriptsOf('show')[0]!
    /** runs the page's script with a parent and the given origin's message; what it showed */
    const run = (origin: string, port = '', parentIsSelf = false, at = 'http://localhost') => {
      const shown: unknown[] = []
      const listeners: ((event: unknown) => void)[] = []
      const parent = { postMessage: () => undefined }
      const { protocol, hostname } = new URL(port ? at : 'https://usercontent.gladoffice.com')
      const context = {
        location: { protocol, hostname, port },
        parent,
        self: parentIsSelf ? parent : {},
        addEventListener: (type: string, listener: (event: unknown) => void) =>
          type === 'message' && listeners.push(listener),
        removeEventListener: () => undefined,
        navigator,
        ResizeObserver: class {
          observe() {}
        },
        document: {
          open: () => undefined,
          write: (html: string) => shown.push(html),
          close: () => undefined,
        },
      }
      runInNewContext(receiver, context)
      for (const listener of listeners)
        listener({ source: parent, origin, data: { type: 'gladoffice-content', html: '<p>x</p>' } })
      return shown
    }
    expect(run(APP)).toEqual(['<p>x</p>'])
    expect(run('tauri://localhost')).toEqual(['<p>x</p>'])
    expect(run('app://gladoffice')).toEqual(['<p>x</p>'])
    expect(run('app://other')).toEqual([])
    expect(run('https://attacker.example')).toEqual([])
    expect(run('null')).toEqual([])
    // a local app ten ports down, on the same host, and no other port
    expect(run('http://localhost:4174', '4184')).toEqual(['<p>x</p>'])
    expect(run('http://localhost:4175', '4184')).toEqual([])
    expect(run('http://127.0.0.1:4174', '4184')).toEqual([])
    // a preview on the LAN by its address, over HTTPS: the same scheme and host only
    const lan = 'https://192.168.1.3'
    expect(run('https://192.168.1.3:4443', '4453', false, lan)).toEqual(['<p>x</p>'])
    expect(run('http://192.168.1.3:4443', '4453', false, lan)).toEqual([])
    expect(run('https://192.168.1.4:4443', '4453', false, lan)).toEqual([])
    // Present's page checks the same
    const present = scriptsOf('present')[0]!
    const presented = (origin: string) => {
      const listeners: ((event: unknown) => void)[] = []
      const parent = { postMessage: () => undefined }
      let parsed = 0
      runInNewContext(present, {
        location: { protocol: 'https:', hostname: '192.168.1.3', port: '4453' },
        parent,
        window: {},
        addEventListener: (_: string, listener: (event: unknown) => void) =>
          listeners.push(listener),
        DOMParser: class {
          parseFromString() {
            parsed++
            throw new Error('parsed')
          }
        },
      })
      for (const listener of listeners)
        try {
          listener({ source: parent, origin, data: { type: 'gladoffice-present-page', html: '' } })
        } catch {
          /* the stub stops at the parse */
        }
      return parsed
    }
    expect(presented('https://192.168.1.3:4443')).toBe(1)
    expect(presented('https://attacker.example:4443')).toBe(0)
    // opened at the top of a tab: nothing
    expect(run(APP, '', true)).toEqual([])
  })

  it('a page takes content only from its parent window, and only once', () => {
    const receiver = scriptsOf('show')[0]!
    const shown: unknown[] = []
    const listeners = new Set<(event: unknown) => void>()
    const keys: ((event: unknown) => void)[] = []
    const told: unknown[] = []
    const parent = { postMessage: (data: { type: string }) => told.push(data.type) }
    runInNewContext(receiver, {
      location: { protocol: 'https:', hostname: 'usercontent.gladoffice.com', port: '' },
      parent,
      self: {},
      addEventListener: (type: string, listener: (event: unknown) => void) =>
        type === 'keydown' ? keys.push(listener) : type === 'message' && listeners.add(listener),
      removeEventListener: (_: string, listener: (event: unknown) => void) =>
        listeners.delete(listener),
      navigator,
      ResizeObserver: class {
        observe() {}
      },
      document: {
        open: () => told.push('document.open'),
        write: (html: string) => shown.push(html),
        close: () => undefined,
      },
    })
    expect(told).toEqual(['gladoffice-content-ready'])
    const send = (source: unknown, html: string) => {
      for (const listener of [...listeners])
        listener({ source, origin: APP, data: { type: 'gladoffice-content', html } })
    }
    // another window of the app's own origin (an opener, a sibling frame) is not the parent
    send({}, '<p>from another window</p>')
    expect(shown).toEqual([])
    send(parent, '<p>first</p>')
    expect(shown).toEqual(['<p>first</p>'])
    // the parent hears it took the content before document.open, which would stop a reload
    // the parent began (docs/spec/architecture.md, Outside content, Messages)
    expect(told).toEqual(['gladoffice-content-ready', 'gladoffice-content-shown', 'document.open'])
    // a second message, even from the parent, never replaces what the page shows
    send(parent, '<p>replacement</p>')
    expect(shown).toEqual(['<p>first</p>'])
    expect(listeners.size).toBe(0)
    // of the keys pressed in it the page tells its parent F6 alone, the way out of the editor
    // (docs/spec/accessibility.md, Keyboard › No trap)
    told.length = 0
    const preventDefault = vi.fn()
    for (const event of [
      { key: 'a' },
      { key: 'Tab' },
      { key: 'F6', altKey: true },
      { key: 'F6', metaKey: true },
    ])
      keys[0]!({ ...event, preventDefault })
    expect(told).toEqual([])
    keys[0]!({ key: 'F6', ctrlKey: true, preventDefault })
    expect(told).toEqual(['gladoffice-content-leave'])
    expect(preventDefault).toHaveBeenCalledOnce()
    expect(keys).toHaveLength(1)
  })

  it.each([
    ['a page that scrolls is a Tab stop, and one that fits its frame is not', 'Chrome/151.0', '0'],
    // a tabindex on the root of a page without links keeps Shift+Tab in it there
    ['Firefox makes the page a Tab stop itself', 'Gecko/20100101 Firefox/153.0', null],
  ])('%s', (_, userAgent, scrolling) => {
    const { window } = new JSDOM('<!doctype html><body></body>', {
      runScripts: 'outside-only',
      url: 'https://usercontent.gladoffice.com/show',
    })
    Object.defineProperty(window.navigator, 'userAgent', { value: userAgent })
    let resized = () => {}
    let height = 100
    Object.defineProperty(window.HTMLElement.prototype, 'clientHeight', { get: () => 100 })
    Object.defineProperty(window.HTMLElement.prototype, 'scrollHeight', { get: () => height })
    const parent = { postMessage: () => undefined }
    Object.assign(window, {
      fakeParent: parent,
      ResizeObserver: class {
        constructor(on: () => void) {
          resized = on
        }
        observe() {}
      },
    })
    // jsdom's parent cannot be replaced: the script gets one of its own
    window.eval(`(function (parent) {${scriptsOf('show')[0]!}})(fakeParent)`)
    const event = new window.Event('message')
    Object.assign(event, { data: { type: 'gladoffice-content', html: '<p>x</p>' } })
    Object.defineProperties(event, { source: { value: parent }, origin: { value: APP } })
    window.dispatchEvent(event)
    const stop = () => window.document.documentElement.getAttribute('tabindex')
    resized()
    expect(stop()).toBeNull()
    height = 101
    resized()
    expect(stop()).toBe(scrolling)
    // a frame made taller fits its page again
    height = 100
    window.dispatchEvent(new window.Event('resize'))
    expect(stop()).toBeNull()
    window.close()
  })

  it('a local content server is framed by its app at the address it was reached by', () => {
    // the app's origins: this machine's, and the request's host when it is an address (a LAN preview)
    expect(localAppOrigins('http:', 4174)).toEqual([
      'http://localhost:4174',
      'http://127.0.0.1:4174',
    ])
    expect(localAppOrigins('https:', 4443, '192.168.1.3:4453')).toEqual([
      'https://localhost:4443',
      'https://127.0.0.1:4443',
      'https://192.168.1.3:4443',
    ])
    expect(localAppOrigins('http:', 4174, '[::1]:4184')).toContain('http://[::1]:4174')
    // a name or anything else in the Host header adds nothing
    expect(localAppOrigins('http:', 4174, 'attacker.example:4184')).toHaveLength(2)
    expect(localAppOrigins('http:', 4174, '1.2.3.4; script-src *')).toHaveLength(2)
    // the app frames its content server the same way, ten ports up
    expect(localContentOrigins('https:', 4443, '192.168.1.3:4443')).toContain(
      'https://192.168.1.3:4453',
    )
  })

  it('the measuring page runs only its measuring script and answers only its parent', async () => {
    // our two scripts by hash, and nothing else: no inline, eval, blob or other site
    const scripts = scriptsOf('measure-hyperframes')
    expect(scripts).toHaveLength(2)
    expect(policyOf('measure-hyperframes').get('script-src')!.split(' ')).toEqual(
      scripts.map((script) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`),
    )
    // the measuring script: answers the parent alone, with plain data
    const posted: unknown[][] = []
    const page: Record<string, unknown> = {
      parent: { postMessage: (...args: unknown[]) => posted.push(args) },
    }
    page.self = page
    runInNewContext(scripts[0]!, page)
    const measure = page.gladofficeMeasure as { answerParent(data: unknown): Promise<void> }
    await measure.answerParent({ html: 1 })
    expect(posted).toEqual([
      [{ type: 'gladoffice-measured', error: 'Not a composition to measure.' }, '*'],
    ])
    // the receiver hands it a composition only from the app that framed the page
    const run = (origin: string) => {
      const taken: unknown[] = []
      const listeners: ((event: unknown) => void)[] = []
      const parent = { postMessage: () => undefined }
      runInNewContext(scripts[1]!, {
        location: { hostname: 'usercontent.gladoffice.com', port: '' },
        parent,
        self: {},
        addEventListener: (_: string, listener: (event: unknown) => void) =>
          listeners.push(listener),
        removeEventListener: () => undefined,
        gladofficeMeasure: { answerParent: (data: unknown) => taken.push(data) },
      })
      const data = { type: 'gladoffice-content', html: '<p>x</p>', name: 'a', notes: [] }
      for (const listener of listeners) listener({ source: parent, origin, data })
      for (const listener of listeners) listener({ source: {}, origin: APP, data })
      return taken
    }
    expect(run(APP)).toHaveLength(1)
    expect(run('https://attacker.example')).toEqual([])
    expect(run('null')).toEqual([])
  })

  it('the HTML-to-Word page runs only its own scripts and answers only its parent', async () => {
    // html2canvas, the converter and the receiver, by hash: no inline, eval, blob or other site
    const scripts = scriptsOf('html2docx')
    expect(scripts).toHaveLength(3)
    const policy = policyOf('html2docx')
    expect(policy.get('script-src')!.split(' ')).toEqual(
      scripts.map((script) => `'sha256-${createHash('sha256').update(script).digest('base64')}'`),
    )
    expect(policy.get('connect-src')).toBe("'none'")
    expect(policy.get('img-src')).toBe('data: blob:')
    expect(policy.get('sandbox')).toBe('allow-scripts allow-same-origin')
    // as a browser parses the page: the bundles' text (`<!--` and the like) ends no script
    // early, so each is the script its hash names
    const parsed = new JSDOM(site.files[site.pages.html2docx]!).window.document.scripts
    expect([...parsed].map((script) => script.text)).toEqual(scripts)
    // the converter answers the parent alone (a top window here: its parent is itself)
    const { window } = new JSDOM('<!doctype html><body></body>', { runScripts: 'outside-only' })
    const posted = vi.spyOn(window, 'postMessage').mockImplementation(() => {})
    // in order, as the page runs them: the converter takes html2canvas from the first
    window.eval(`${scripts[0]!};${scripts[1]!}`)
    const convert = (window as unknown as Record<string, unknown>).gladofficeHtml2docx as {
      answer(data: unknown): Promise<void>
    }
    await convert.answer({ html: 1 })
    // (a bundled library's setImmediate polyfill posts '' to itself)
    expect(posted.mock.calls.filter(([message]) => message !== '')).toEqual([
      [{ type: 'gladoffice-html2docx', ok: false, error: 'Not a page to convert.' }, '*', []],
    ])
    window.close()
    // the receiver hands it the page only from the app that framed it, once
    const run = (origin: string) => {
      const taken: unknown[] = []
      const listeners: ((event: unknown) => void)[] = []
      const parent = { postMessage: () => undefined }
      runInNewContext(scripts[2]!, {
        location: { hostname: 'usercontent.gladoffice.com', port: '' },
        parent,
        self: {},
        addEventListener: (_: string, listener: (event: unknown) => void) =>
          listeners.push(listener),
        removeEventListener: (_: string, listener: (event: unknown) => void) =>
          listeners.splice(listeners.indexOf(listener), 1),
        gladofficeHtml2docx: { answer: (data: unknown) => taken.push(data) },
      })
      const data = { type: 'gladoffice-content', html: '<p>x</p>' }
      for (const listener of [...listeners]) listener({ source: {}, origin: APP, data })
      for (const listener of [...listeners]) listener({ source: parent, origin, data })
      for (const listener of [...listeners]) listener({ source: parent, origin, data })
      return taken
    }
    expect(run(APP)).toHaveLength(1)
    expect(run('https://attacker.example')).toEqual([])
    expect(run('null')).toEqual([])
  })

  it("the present page allows the code frame's script", () => {
    // docs/spec/code-layer.md, 7: an exported page's srcdoc code frame inherits Present's
    // policy (tools/tests/code-site-runtime.test.mjs checks the hash names that script)
    expect(codeFrameHash()).toMatch(/^sha256-[A-Za-z0-9+/]{43}=$/)
    expect(policyOf('present').get('script-src')!.split(' ')).toEqual([
      `'sha256-${createHash('sha256').update(scriptsOf('present')[0]!).digest('base64')}'`,
      `'${codeFrameHash()}'`,
      'blob:',
      'data:',
    ])
  })

  it('the present frame runs only its own bootstrap and blob scripts and loads nothing', () => {
    // docs/spec/editors/website-app.md, Present: pictures, clips and fonts only data: and
    // blob:, no connections, no forms; a wildcard here would let a page call home
    const policy = policyOf('present')
    expect(policy.get('default-src')).toBe("'none'")
    expect(policy.get('style-src')).toBe("'unsafe-inline'")
    for (const kind of ['img-src', 'media-src', 'font-src'])
      expect(policy.get(kind)?.split(' '), kind).toEqual(['data:', 'blob:'])
    expect(policy.get('form-action')).toBe("'none'")
    // left out, so default-src 'none' applies
    for (const kind of ['connect-src', 'frame-src', 'child-src', 'worker-src', 'object-src'])
      expect(policy.has(kind), kind).toBe(false)
    expect(policy.get('sandbox')).toBe('allow-scripts')
    expect(scriptsOf('present')).toHaveLength(1)
    const scripts = policy.get('script-src')!
    expect(scripts).toContain('blob:')
    expect(scripts).not.toMatch(/unsafe|https?:|\*/)
  })

  it('the code page runs only its own and data scripts, loads nothing and connects nowhere', () => {
    // docs/spec/code-layer.md, 2: our two scripts by hash; the worker and the author's
    // script are data: scripts, which inherit this policy
    const scripts = scriptsOf('code')
    expect(scripts).toHaveLength(2)
    const policy = policyOf('code')
    expect(policy.get('script-src')!.split(' ')).toEqual([
      ...scripts.map((s) => `'sha256-${createHash('sha256').update(s).digest('base64')}'`),
      'data:',
    ])
    expect(policy.get('sandbox')).toBe('allow-scripts')
    expect(policy.get('connect-src')).toBe("'none'")
    policy.delete('frame-ancestors')
    expect([...policy.values()].join(' ')).not.toMatch(/https?:|unsafe-eval|\*/)
    expect(site.headers(site.pages.code, [APP])['Cross-Origin-Embedder-Policy']).toBe(
      'require-corp',
    )
    // no worker-src or child-src of its own: a worker falls back to script-src
    expect(policy.has('worker-src') || policy.has('child-src')).toBe(false)
    // the page's script only defines its entry and carries the worker as text; the worker
    // only waits for the page's one message; the receiver hands the page the app's port,
    // from the app that framed the page alone
    const page: Record<string, unknown> = {}
    runInNewContext(scripts[0]!, page)
    expect(typeof (page.gladofficeCode as { answerParent?: unknown }).answerParent).toBe('function')
    expect(codeWorkerScript()).toMatch(/gladofficeCode\.listen\(self\)$/)
    expect(scripts[0]).toContain('gladofficeCode.listen(self)')
    const heard: string[] = []
    const worker: Record<string, unknown> = {
      addEventListener: (type: string) => heard.push(type),
    }
    worker.self = worker
    runInNewContext(codeWorkerScript(), worker)
    expect(heard).toEqual(['message'])
    const run = (origin: string) => {
      const taken: unknown[][] = []
      const listeners: ((event: unknown) => void)[] = []
      const parent = { postMessage: () => undefined }
      runInNewContext(scripts[1]!, {
        location: { hostname: 'usercontent.gladoffice.com', port: '' },
        parent,
        self: {},
        addEventListener: (_: string, listener: (event: unknown) => void) =>
          listeners.push(listener),
        removeEventListener: () => undefined,
        gladofficeCode: { answerParent: (...args: unknown[]) => taken.push(args) },
      })
      const data = { type: 'gladoffice-content', script: 'glad.render = () => {}' }
      const ports = ['port']
      for (const listener of listeners) listener({ source: parent, origin, data, ports })
      return taken
    }
    expect(run(APP)).toEqual([
      [expect.objectContaining({ script: 'glad.render = () => {}' }), ['port']],
    ])
    expect(run('https://attacker.example')).toEqual([])
    expect(run('null')).toEqual([])
  })

  it('a page is named by its headers as well as its markup, so a changed policy is never served from a year-old cache', () => {
    for (const file of Object.values(site.pages)) {
      const digest = createHash('sha256')
        .update(site.files[file]! + JSON.stringify(site.headers(file, null)))
        .digest('base64')
        .replace(/[^a-z0-9]/gi, '')
        .slice(0, 12)
      expect(file).toMatch(new RegExp(`^[a-z0-9-]+\\.${digest}\\.html$`))
    }
  })

  it('the preview answers a content page as Cloudflare Pages does: 308, then the policy of the address without .html', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-usercontent-'))
    try {
      const file = writeContentSite(dir, `${APP}/`).pages.show
      const clean = file.replace(/\.html$/, '')
      const at = (
        path: string,
        rules = parseStaticHeaders(readFileSync(join(dir, '_headers'), 'utf8')),
      ) => previewContentPage(dir, rules, path, ['http://localhost:4174'])
      const moved = at(`/${file}`)
      expect([moved.status, moved.headers.Location, moved.body]).toEqual([
        308,
        `/${clean}`,
        undefined,
      ])
      const page = at(`/${clean}`)
      expect(page.status).toBe(200)
      expect(page.body).toBe(readFileSync(join(dir, file), 'utf8'))
      expect(page.headers['Content-Security-Policy']).toContain(
        'frame-ancestors http://localhost:4174; sandbox',
      )
      // a rule for the .html address alone leaves the page to the site-wide policy, as on the host
      const old = parseStaticHeaders(
        `/*\n  Content-Security-Policy: default-src 'none'; frame-ancestors 'none'\n/${file}\n  ! Content-Security-Policy\n  Content-Security-Policy: sandbox\n`,
      )
      expect(at(`/${clean}`, old).headers['Content-Security-Policy']).toBe(
        "default-src 'none'; frame-ancestors 'none'",
      )
      for (const path of [
        '/',
        '/other',
        '/other.html',
        '/_headers',
        '/desktop-headers.json',
        '/../x',
      ])
        expect(at(path).status, path).toBe(404)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('the build writes the pages and host headers that say the same', () => {
    const dir = mkdtempSync(join(tmpdir(), 'gladoffice-usercontent-'))
    try {
      const written = writeContentSite(dir, `${APP}/`)
      // the rules list is named by its content, so a retried deploy still finds the previous
      // release's beside the new one (tools/release-manifest.mjs --carry-over)
      const list = readdirSync(dir).find((name) => /^page-headers\.[0-9a-z]{12}\.json$/.test(name))
      expect(list).toBeDefined()
      expect(readdirSync(dir).sort()).toEqual(
        [...Object.values(written.pages), '_headers', 'desktop-headers.json', list].sort(),
      )
      const text = readFileSync(join(dir, '_headers'), 'utf8')
      const rules = parseStaticHeaders(text)
      // the host joins a header two matching rules set: no page gets a value twice
      for (const path of [...Object.values(written.pages).map((file) => `/${file}`), '/x.json'])
        for (const [name, value] of Object.entries(headersForPath(rules, path))) {
          const parts = value.split(', ')
          expect(new Set(parts).size, `${path} ${name}: ${value}`).toBe(parts.length)
        }
      for (const file of Object.values(written.pages))
        expect(headersForPath(rules, `/${file}`)).toEqual(written.headers(file, [APP]))
      // Cloudflare Pages sends /page.html to /page and gives that address's rules
      for (const file of Object.values(written.pages))
        expect(headersForPath(rules, `/${file.replace(/\.html$/, '')}`)).toEqual(
          written.headers(file, [APP]),
        )
      // each page's own lines, which the next release's deploy adds back when it keeps the page
      // (tools/release-manifest.mjs --carry-over)
      const own = JSON.parse(readFileSync(join(dir, list!), 'utf8'))
      expect(Object.keys(own).sort()).toEqual(Object.values(written.pages).sort())
      for (const [file, lines] of Object.entries(own as Record<string, string[]>))
        expect(text).toContain(`/${file}\n${lines.map((line) => `  ${line}`).join('\n')}\n`)
      // anything else there is framed by no one and runs nothing
      for (const path of ['/other.html', '/other', '/show', '/', `/${written.pages.show}x`])
        expect(headersForPath(rules, path)['Content-Security-Policy'], path).toBe(
          "default-src 'none'; frame-ancestors 'none'",
        )
      // the desktop app's scheme serves the same pages without frame-ancestors
      const desktop = JSON.parse(readFileSync(join(dir, 'desktop-headers.json'), 'utf8'))
      expect(desktop[written.pages.show]['Content-Security-Policy']).not.toContain(
        'frame-ancestors',
      )
      expect(desktop[written.pages.show]['Content-Security-Policy']).toContain('sandbox')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the preview content server', () => {
  it('answers the built pages from their folder, and nothing outside it', async () => {
    // a resolved folder in the system's own form (`D:\…` on Windows, where a test for `/`
    // refused every page, and Present showed nothing)
    const dir = mkdtempSync(join(tmpdir(), 'usercontent-preview-'))
    const closed = new EventEmitter()
    try {
      const written = writeContentSite(dir, `${APP}/`)
      const port = 41_000 + Math.floor(Math.random() * 1000)
      const plugin = usercontentSite(dir, `${APP}/`) as unknown as {
        configurePreviewServer: (server: unknown) => void
      }
      plugin.configurePreviewServer({ config: { preview: { port } }, httpServer: closed })
      const at = (path: string) => fetch(`http://127.0.0.1:${port + 10}${path}`)
      const page = await at(`/${written.pages.show}`)
      expect(page.status).toBe(200)
      expect(page.headers.get('content-security-policy')).toContain(
        `frame-ancestors http://localhost:${port} http://127.0.0.1:${port}`,
      )
      for (const path of ['/_headers', '/missing.html', '/%2e%2e/package.json'])
        expect((await at(path)).status, path).toBe(404)
    } finally {
      closed.emit('close')
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
