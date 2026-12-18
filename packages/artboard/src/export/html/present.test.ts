// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Present for websites and apps (docs/spec/editors.md, Website & App design › Present).
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ArtboardDocument } from '../../types'
import { createDocument, createImage, createPage, createText } from '../../utils/factory'
import { createMedia } from '../../media/media'
import { buildHtmlFiles, htmlPageFiles } from './bundle'
import { presentedExport, singleHtmlFile } from './present'

const PNG = `data:image/png;base64,${btoa('png-bytes')}`
const SVG = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg"/>')}`

afterEach(() => vi.restoreAllMocks())

const FONTS = {
  fonts: [
    {
      family: 'Inter',
      path: 'inter/a.woff2',
      weight: [100, 900] as [number, number],
      mime: 'font/woff2' as const,
      bytes: new Uint8Array([1, 2, 3]),
    },
  ],
  licenses: [{ path: 'inter/OFL.txt', bytes: new Uint8Array([4]) }],
  missing: [],
}

function site(kind: 'site' | 'app' = 'site'): ArtboardDocument {
  const d = {
    ...createDocument({ width: kind === 'app' ? 390 : 1440, height: kind === 'app' ? 844 : 900 }),
    kind,
  }
  d.pages = [createPage(), createPage()]
  d.pages[0].name = 'Home'
  d.pages[1].name = 'Menu'
  d.pages[0].elements = [
    createImage({ id: 'hero', src: PNG }),
    createText({
      id: 'reveal',
      text: 'Hello',
      fontFamily: 'Inter',
      y: 700,
      animation: { effect: 'fly-up', duration: 600, delay: 0, trigger: 'auto', order: 0 },
    }),
    createText({ id: 'nav', text: 'Menu', link: { page: d.pages[1].id } }),
    createText({ id: 'web', text: 'Shop', link: { url: 'https://example.com/shop' } }),
  ]
  d.pages[1].elements = [
    createMedia({
      kind: 'video',
      src: 'data:video/webm;base64,AAEC',
      mimeType: 'video/webm',
      poster: PNG,
    }),
  ]
  return d
}

const build = (d: ArtboardDocument, kind: 'site' | 'app') =>
  presentedExport(buildHtmlFiles(d, kind, FONTS), htmlPageFiles(d, kind))

const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html')

describe('Present for websites and apps', () => {
  it('a presented page is the exported page with its stylesheets, fonts and pictures inline', () => {
    const d = site()
    const files = buildHtmlFiles(d, 'site', FONTS)
    const shown = presentedExport(files, htmlPageFiles(d, 'site'))
    const home = parse(shown.page('index.html')!)
    // the export's own markup, scripts and all
    const exported = parse(files.get('index.html') as string)
    expect(home.querySelector('.artboard-scale')?.innerHTML).toBe(
      exported
        .querySelector('.artboard-scale')
        ?.innerHTML.replace(/src="assets\/1\.png"/g, `src="${PNG}"`),
    )
    expect(home.querySelector('link')).toBeNull()
    const css = Array.from(home.querySelectorAll('style'))
      .map((s) => s.textContent)
      .join('\n')
    // tokens.css and fonts/fonts.css, with the font file as a data URL
    expect(css).toContain('--page-width: 1440px;')
    expect(css).toContain(`src:url("data:font/woff2;base64,${btoa('\x01\x02\x03')}")`)
    expect(home.querySelector('img')?.getAttribute('src')).toBe(PNG)
    const menu = parse(shown.page('menu.html')!)
    expect(menu.querySelector('video')?.getAttribute('src')).toBe('data:video/webm;base64,AAEC')
    expect(menu.querySelector('video')?.getAttribute('poster')).toBe(PNG)
  })

  it("a presented page keeps the export's scripts and names no file", () => {
    const d = site()
    const files = buildHtmlFiles(d, 'site', FONTS)
    const html = presentedExport(files, htmlPageFiles(d, 'site')).page('index.html')!
    const scripts = Array.from(parse(html).querySelectorAll('script')).map((s) => s.textContent)
    expect(scripts).toEqual(
      Array.from(parse(files.get('index.html') as string).querySelectorAll('script')).map(
        (s) => s.textContent,
      ),
    )
    // the scroll reveal runs (docs/spec/motion.md, 9.7)
    expect(scripts.join('')).toContain('var REVEAL = ')
    expect(html).not.toMatch(/(src|href|poster)="(assets|fonts)\//)
    expect(html).not.toMatch(/url\("?(assets|fonts|inter)\//)
    expect(html).not.toContain('tokens.css')
    // links stay as the export writes them: the frame follows them
    expect(html).toContain('href="menu.html"')
    expect(html).toContain('href="https://example.com/shop"')
  })

  const flyThroughFiles = () =>
    new Map<string, string | Uint8Array>([
      [
        'index.html',
        '<!doctype html><html><body><div class="gladoffice-fly-through-backdrop"><img src="assets/fly-through-1-1.png"></div>' +
          '<script type="application/json" id="gladoffice-fly-through">{"a":1,"stills":["assets/fly-through-1-1.png"],"page":"index.html"}</script>' +
          '<script type="module" src="js/fly-through-strip.js"></script></body></html>',
      ],
      ['js/fly-through-strip.js', 'console.log("flyThrough")'],
      ['assets/fly-through-1-1.png', new Uint8Array([1])],
    ])

  it("a presented page carries the folder's runtimes inline and starts its first view when shown", () => {
    const files = flyThroughFiles()
    const page = parse(presentedExport(files, ['index.html']).page('index.html')!)
    // a fly-through's runtime (docs/spec/fly-through.md) comes inline, still a module
    const run = page.querySelector('script[type="module"]')!
    expect(run.hasAttribute('src')).toBe(false)
    expect(run.textContent).toBe('console.log("flyThrough")')
    // its stills as data, wherever the page names them
    const png = `data:image/png;base64,${btoa('\x01')}`
    expect(JSON.parse(page.getElementById('gladoffice-fly-through')!.textContent!)).toEqual({
      a: 1,
      stills: [png],
      page: 'index.html',
    })
    expect(page.querySelector('.gladoffice-fly-through-backdrop img')?.getAttribute('src')).toBe(
      png,
    )
    // the runtime waits for Present's reveal before the first view's entrances (website-app.md, Reveal)
    expect(page.documentElement.hasAttribute('data-present')).toBe(true)
    // a downloaded single file plays as the export does
    expect(singleHtmlFile(files, ['index.html'])).not.toContain('data-present')
  })

  it('a presented page changes no script element in place, a Trusted Types sink', () => {
    const parseFromString = DOMParser.prototype.parseFromString
    const observers: MutationObserver[] = []
    vi.spyOn(DOMParser.prototype, 'parseFromString').mockImplementation(function (
      this: DOMParser,
      ...args: Parameters<DOMParser['parseFromString']>
    ) {
      const doc = parseFromString.apply(this, args)
      const observer = new MutationObserver(() => {})
      observer.observe(doc, {
        subtree: true,
        childList: true,
        characterData: true,
        attributes: true,
      })
      observers.push(observer)
      return doc
    })
    presentedExport(flyThroughFiles(), ['index.html']).page('index.html')
    const changed = observers
      .flatMap((observer) => observer.takeRecords())
      .filter(
        (record) =>
          record.target.nodeName === 'SCRIPT' || record.target.parentNode?.nodeName === 'SCRIPT',
      )
    expect(observers).toHaveLength(1)
    expect(changed).toEqual([])
  })

  it("presented pages are the export's files, page by page, for a website and an app", () => {
    expect(build(site(), 'site').pages).toEqual(['index.html', 'menu.html'])
    const app = build(site('app'), 'app')
    expect(app.pages).toEqual(['screen-1-home.html', 'screen-2-menu.html'])
    const screen = parse(app.page('screen-1-home.html')!)
    expect(screen.querySelector('.artboard-frame')?.getAttribute('data-mode')).toBe('app')
    expect(screen.querySelector('a[href="screen-2-menu.html"]')).not.toBeNull()
  })

  it("building the pages asks the editor's own address for no file", () => {
    // a browser fetches an element's picture or clip as soon as it has an address in a live
    // document (attached or not), so `assets/1.svg` there is a request to the editor's server
    const d = site()
    d.pages[0].elements.push(createImage({ id: 'svg', src: SVG }))
    const named: { el: Element; live: boolean }[] = []
    const setAttribute = Element.prototype.setAttribute
    vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
      this: Element,
      name: string,
      value: string,
    ) {
      if (/^(src|poster|href)$/.test(name) && /^(assets|fonts)\//.test(value))
        named.push({ el: this, live: this.ownerDocument === document })
      setAttribute.call(this, name, value)
    })
    const files = buildHtmlFiles(d, 'site', FONTS)
    vi.restoreAllMocks()
    // the export still writes its files and names them
    expect(files.has('assets/2.svg')).toBe(true)
    expect(files.get('menu.html')).toMatch(/<video[^>]* src="assets\/3\.webm"/)
    // but only in markup that loads nothing (a template's inert content)
    expect(named.length).toBeGreaterThan(0)
    expect(named.filter((n) => n.live || n.el.ownerDocument === document)).toEqual([])
    // and Present shows every picture from its data
    const shown = presentedExport(files, htmlPageFiles(d, 'site'))
    const srcs = Array.from(parse(shown.page('index.html')!).querySelectorAll('img')).map((i) =>
      i.getAttribute('src'),
    )
    expect(srcs).toContain(PNG)
    expect(srcs).toContain(`data:image/svg+xml;base64,${btoa(decodeURIComponent(SVG.slice(19)))}`)
  })

  it("a presented page leaves out the page's own light/dark toggle", () => {
    const files = new Map<string, string | Uint8Array>([
      [
        'index.html',
        '<!doctype html><html><head></head><body><p>Hi</p><button type="button" data-scheme-toggle>x</button></body></html>',
      ],
    ])
    const page = presentedExport(files as never, ['index.html']).page('index.html')!
    expect(page).toContain('<p>Hi</p>')
    expect(page).not.toContain('data-scheme-toggle')
    expect(singleHtmlFile(files as never, ['index.html'])).toContain('data-scheme-toggle')
  })

  it('a file the export does not have is no page', () => {
    const shown = build(site(), 'site')
    expect(shown.page('nowhere.html')).toBeNull()
    expect(shown.page('tokens.css')).toBeNull()
    expect(shown.page('README.md')).toBeNull()
  })

  it('a big clip goes to the frame as a file of its own, not a data URL in the page', () => {
    const d = site()
    // a 1 MB clip
    let raw = ''
    for (let i = 0; i < 1 << 20; i++) raw += String.fromCharCode(i % 251)
    const big = btoa(raw)
    ;(d.pages[1]!.elements[0] as { src: string }).src = `data:video/webm;base64,${big}`
    const shown = build(d, 'site')
    const html = shown.page('menu.html')!
    expect(html.length).toBeLessThan(200_000)
    const src = parse(html).querySelector('video')!.getAttribute('src')!
    expect(src).not.toMatch(/^data:/)
    const blob = shown.files!.get(src)!
    expect(blob.type).toBe('video/webm')
    expect(blob.size).toBe(1 << 20)
    // small pictures stay inline
    expect(parse(html).querySelector('video')!.getAttribute('poster')).toBe(PNG)
  })
})

describe('the motion policy in Present (docs/spec/motion.md, 9.27)', () => {
  /** the level a presented page bakes in: its `MOTION` */
  const level = (html: string) => /var MOTION = ([^;]+);/.exec(html)?.[1]

  it('Present shows a website under its motion policy', () => {
    for (const kind of ['site', 'app'] as const) {
      const d = site(kind)
      const first = htmlPageFiles(d, kind)[0]!
      d.motion = { policy: 'never' }
      expect(level(build(d, kind).page(first)!)).toBe("'off'")
      d.motion = { policy: 'always' }
      expect(level(build(d, kind).page(first)!)).toBe("'full'")
      for (const motion of [{ policy: 'system' as const }, undefined]) {
        d.motion = motion
        expect(level(build(d, kind).page(first)!)).toContain(
          "matchMedia('(prefers-reduced-motion: reduce)')",
        )
      }
    }
  })

  it('designs and decks export under their motion policy', () => {
    for (const kind of ['deck', 'design'] as const) {
      const d = { ...site('site'), kind }
      const html = () => buildHtmlFiles(d, kind, FONTS).get(htmlPageFiles(d, kind)[0]!) as string
      d.motion = { policy: 'always' }
      expect(level(html())).toBe("'full'")
      d.motion = { policy: 'never' }
      expect(level(html())).toBe("'off'")
      delete d.motion
      expect(level(html())).toContain("matchMedia('(prefers-reduced-motion: reduce)')")
    }
  })
})
