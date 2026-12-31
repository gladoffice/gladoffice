// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.md.
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { stepShown } from '../../utils/pages'
import type { ArtboardDocument, GroupElement } from '../../types'
import {
  createDocument,
  createImage,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import { extractAssets, pageSlugs } from './assets'
import { renderPageMarkup } from './render'
import { buildHtmlFiles, exportHtml, exportHtmlFiles } from './bundle'
import { arriving } from './present'
import { styleRange } from '../../text/runs'
import { createMedia } from '../../media/media'
import { textureFill } from '../../textures/procedural'

const PNG = `data:image/png;base64,${btoa('png-bytes')}`

function doc(): ArtboardDocument {
  const d = createDocument({ width: 800, height: 600 })
  d.pages.push(createPage(), createPage())
  return d
}

describe('extractAssets', () => {
  it('stores each picture once and points every use at the file', () => {
    const d = doc()
    const group = {
      ...createText(),
      type: 'group',
      children: [createImage({ src: PNG })],
    } as unknown as GroupElement
    d.pages[0].elements = [createImage({ src: PNG }), group]
    d.pages[1].elements = [createImage({ src: 'https://example.com/a.jpg' })]
    const { doc: out, files } = extractAssets(d)
    expect([...files.keys()]).toEqual(['assets/1.png'])
    expect(new TextDecoder().decode(files.get('assets/1.png'))).toBe('png-bytes')
    const srcs = [
      out.pages[0].elements[0],
      (out.pages[0].elements[1] as GroupElement).children[0],
    ].map((e) => (e as { src: string }).src)
    expect(srcs).toEqual(['assets/1.png', 'assets/1.png'])
    expect((out.pages[1].elements[0] as { src: string }).src).toBe('https://example.com/a.jpg')
    // the input is untouched
    expect((d.pages[0].elements[0] as { src: string }).src).toBe(PNG)
  })

  it('decodes non-base64 data URLs', () => {
    const d = doc()
    d.pages[0].elements = [createImage({ src: 'data:image/png,a%20b' })]
    const { files } = extractAssets(d)
    expect(new TextDecoder().decode(files.get('assets/1.png'))).toBe('a b')
  })

  it('an inert SVG picture becomes a file of the folder', () => {
    const d = doc()
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><defs><linearGradient id="g"/></defs><rect width="8" height="8" fill="url(#g)"/></svg>'
    const svg = `data:image/svg+xml;base64,${btoa(markup)}`
    d.pages[0].elements = [createImage({ src: svg }), createImage({ src: svg })]
    const { doc: out, files } = extractAssets(d)
    expect([...files.keys()]).toEqual(['assets/1.svg'])
    expect(new TextDecoder().decode(files.get('assets/1.svg'))).toBe(markup)
    expect(out.pages[0].elements.map((el) => (el as { src: string }).src)).toEqual([
      'assets/1.svg',
      'assets/1.svg',
    ])
  })

  it('an SVG picture that could run script stays its data URL, never a file of the site', () => {
    const NS = 'xmlns="http://www.w3.org/2000/svg"'
    for (const markup of [
      `<svg ${NS} onload="alert(1)"/>`,
      `<svg ${NS}><script>alert(1)</script></svg>`,
      `<svg ${NS} xmlns:a.b="http://www.w3.org/2000/svg"><a.b:script>alert(1)</a.b:script></svg>`,
      `<svg ${NS}><foreignObject/></svg>`,
      `<svg ${NS}><a href="#x"><set attributeName="href" to="&#106;avascript:alert(1)"/></a></svg>`,
      `<svg ${NS}><a href="#x"><animate attributeName="href" values="javascript:alert(1)"/></a></svg>`,
      `<?xml-stylesheet type="text/xsl" href="#x"?><svg ${NS}/>`,
      `<svg ${NS} xmlns:h="http://www.w3.org/1999/xhtml"><h:meta http-equiv="refresh"/></svg>`,
      `<svg ${NS}><image href="https://example.com/x.png"/></svg>`,
    ]) {
      const d = doc()
      const svg = `data:image/svg+xml,${encodeURIComponent(markup)}`
      d.pages[0].elements = [createImage({ src: svg })]
      const { doc: out, files } = extractAssets(d)
      expect(files.size, markup).toBe(0)
      expect((out.pages[0].elements[0] as { src: string }).src).toBe(svg)
    }
  })
})

describe('media files', () => {
  it('moves embedded clips and posters into files, each once', () => {
    const d = doc()
    const video = createMedia({
      kind: 'video',
      src: 'data:video/webm;base64,AAEC',
      mimeType: 'video/webm',
      poster: 'data:image/png;base64,iVBORw0KGgo=',
    })
    const audio = createMedia({
      kind: 'audio',
      src: 'data:audio/wav;base64,UklGRg==',
      mimeType: 'audio/wav',
    })
    d.pages[0].elements = [video, audio, { ...video, id: 'again' }]
    const { doc: out, files } = extractAssets(d)
    const [v, a, again] = out.pages[0].elements as (typeof video)[]
    expect(v.src).toMatch(/^assets\/\d+\.webm$/)
    expect(v.poster).toMatch(/^assets\/\d+\.png$/)
    expect(a.src).toMatch(/^assets\/\d+\.wav$/)
    expect(again.src).toBe(v.src)
    expect(files.size).toBe(3)
  })
})

describe('pageSlugs', () => {
  it('first page is index; names become safe, unique file stems', () => {
    const d = doc()
    d.pages.push(createPage(), createPage())
    d.pages[0].name = 'Home'
    d.pages[1].name = 'About us'
    d.pages[2].name = 'About us'
    d.pages[3].name = '关于我们'
    d.pages[4].name = 'Café Menü'
    expect(pageSlugs(d)).toEqual(['index', 'about-us', 'about-us-2', 'page-4', 'cafe-menu'])
  })

  it('an unnamed page takes the label of the first link to it, else its role', () => {
    const d = doc()
    d.pages.push(createPage(), createPage())
    const [home, menu, visit, about] = d.pages
    home.elements = [
      createText({ text: 'Menu', link: { page: menu.id } }),
      createText({ text: 'Visit us', link: { page: visit.id } }),
      // a label with no ASCII slug gives way to the role
      createText({ text: '关于我们', link: { page: about.id } }),
    ]
    // a later, longer link to the same page does not rename it
    visit.elements = [createText({ text: 'See the whole menu', link: { page: menu.id } })]
    about.role = 'about'
    for (const p of d.pages) p.name = undefined
    expect(pageSlugs(d)).toEqual(['index', 'menu', 'visit-us', 'about', 'page-5'])
  })

  it('a page named index does not collide', () => {
    const d = doc()
    d.pages[1].name = 'Index'
    expect(pageSlugs(d)).toEqual(['index', 'index-2', 'page-3'])
  })
})

describe('renderPageMarkup', () => {
  it('wraps linked elements in anchors and drops links to missing pages', () => {
    const d = doc()
    const toPage = createText({ id: 'to-page', link: { page: d.pages[1].id } })
    const toUrl = createText({ id: 'to-url', link: { url: 'https://example.com' } })
    const dead = createText({ id: 'dead', link: { page: 'gone' } })
    d.pages[0].elements = [toPage, toUrl, dead]
    const html = renderPageMarkup(d, 0, (id) => (id === d.pages[1].id ? 'about.html' : null))
    const box = document.createElement('div')
    box.innerHTML = html
    const a = box.querySelector('a[data-el-id="to-page"]')
    expect(a?.getAttribute('href')).toBe('about.html')
    const ext = box.querySelector('a[data-el-id="to-url"]')
    expect(ext?.getAttribute('href')).toBe('https://example.com')
    expect(ext?.getAttribute('rel')).toBe('noopener noreferrer')
    expect(ext?.getAttribute('target')).toBe('_blank')
    expect(box.querySelector('[data-el-id="dead"]')?.tagName).toBe('DIV')
    expect(box.querySelector('[data-artboard-page]')).not.toBeNull()
  })

  it('a link inside a linked group is the only anchor; the group links by keyboard and click (docs/spec/motion.md, 9.21)', () => {
    const d = doc()
    const card = {
      ...createShape({ id: 'card', x: 100, y: 100, width: 400, height: 300 }),
      type: 'group',
      link: { page: d.pages[1].id },
      children: [
        createText({ id: 'title', x: 0, y: 0, width: 400, height: 40, text: 'Card' }),
        createText({
          id: 'more',
          x: 0,
          y: 200,
          width: 200,
          height: 40,
          text: 'More',
          link: { url: 'https://example.com' },
        }),
      ],
    } as unknown as GroupElement
    d.pages[0].elements = [card]
    const html = renderPageMarkup(d, 0, (id) => (id === d.pages[1].id ? 'about.html' : null))
    const box = document.createElement('div')
    box.innerHTML = html
    expect(box.querySelectorAll('a a')).toHaveLength(0)
    const group = box.querySelector<HTMLElement>('[data-el-id="card"]')!
    expect(group.tagName).toBe('DIV')
    expect(group.getAttribute('data-href')).toBe('about.html')
    expect(group.getAttribute('role')).toBe('link')
    expect(group.getAttribute('tabindex')).toBe('0')
    // the inner link stays an anchor, inside its group
    const inner = group.querySelector('a[data-el-id="more"]')!
    expect(inner.getAttribute('href')).toBe('https://example.com')
    expect(group.contains(box.querySelector('[data-el-id="title"]'))).toBe(true)
  })

  it('an inner link to where its group goes is dropped and the group is the anchor (docs/spec/motion.md, 9.21)', () => {
    const d = doc()
    const button = {
      ...createShape({ id: 'button', x: 100, y: 100, width: 200, height: 60 }),
      type: 'group',
      link: { page: d.pages[1].id },
      children: [
        createText({
          id: 'label',
          x: 0,
          y: 0,
          width: 200,
          height: 60,
          text: 'About',
          link: { page: d.pages[1].id },
        }),
      ],
    } as unknown as GroupElement
    const site = {
      ...createShape({ id: 'site', x: 100, y: 300, width: 200, height: 60 }),
      type: 'group',
      link: { url: 'https://example.com' },
      children: [
        createText({
          id: 'site-label',
          x: 0,
          y: 0,
          width: 200,
          height: 60,
          text: 'Site',
          link: { url: 'https://example.com' },
        }),
      ],
    } as unknown as GroupElement
    d.pages[0].elements = [button, site]
    const html = renderPageMarkup(d, 0, (id) => (id === d.pages[1].id ? 'about.html' : null))
    const box = document.createElement('div')
    box.innerHTML = html
    expect(box.querySelectorAll('a a')).toHaveLength(0)
    expect(box.querySelector('[data-href]')).toBeNull()
    const outer = box.querySelector<HTMLElement>('[data-el-id="button"]')!
    expect(outer.tagName).toBe('A')
    expect(outer.getAttribute('href')).toBe('about.html')
    expect(outer.querySelector('[data-el-id="label"]')?.tagName).toBe('DIV')
    const ext = box.querySelector<HTMLElement>('[data-el-id="site"]')!
    expect(ext.tagName).toBe('A')
    expect(ext.getAttribute('target')).toBe('_blank')
  })

  it('elements carry their layer name and a stable class for whoever rebuilds the page', () => {
    const d = doc()
    d.pages[0].elements = [
      createText({ id: 'h', name: 'Hero title', text: 'Hello' }),
      createText({ id: 'b', text: 'Body copy that goes on' }),
    ]
    const box = document.createElement('div')
    box.innerHTML = renderPageMarkup(d, 0, () => null)
    const h = box.querySelector('[data-el-id="h"]')!
    expect(h.getAttribute('data-name')).toBe('Hero title')
    expect(h.classList.contains('artboard-el')).toBe(true)
    expect(h.classList.contains('artboard-text')).toBe(true)
    expect(box.querySelector('[data-el-id="b"]')?.getAttribute('data-name')).toBe(
      'Body copy that goes on',
    )
  })

  it('a filled background covers the page in the HTML export', () => {
    for (const kind of ['deck', 'design', 'site', 'video'] as const) {
      const d = createDocument({ width: 800, height: 600 })
      d.kind = kind
      d.pages[0].backgroundImage = { src: 'data:image/png;base64,AA==', mode: 'fill' }
      const box = document.createElement('div')
      box.innerHTML = renderPageMarkup(d, 0, () => null)
      const layer = box.querySelector<HTMLElement>('[data-bg-image]')!
      expect(layer.dataset.bgImage, kind).toBe('fill')
      expect(layer.style.backgroundSize, kind).toBe('cover')
      expect(layer.style.backgroundPosition, kind).toMatch(/^center( center)?$/)
      expect(layer.style.backgroundRepeat, kind).toBe('no-repeat')
    }
  })

  it('a shape whose picture fill says fill covers its box on the canvas and in the HTML export', () => {
    const d = createDocument({ width: 800, height: 600 })
    d.pages[0].elements = [
      createShape({
        id: 'card',
        width: 400,
        height: 200,
        fillImage: { src: 'data:image/png;base64,AA==', mode: 'fill' },
      }),
    ]
    const box = document.createElement('div')
    box.innerHTML = renderPageMarkup(d, 0, () => null)
    const image = box.querySelector('[data-el-id="card"] pattern[id$="-picture"] image')!
    expect(image.getAttribute('preserveAspectRatio')).toBe('xMidYMid slice')
    expect(image.getAttribute('width')).toBe('400')
    expect(image.getAttribute('height')).toBe('200')
    expect(image.getAttribute('transform')).toBe('scale(0.25 0.5)')
  })

  it('html export renders run spans', () => {
    const d = doc()
    const el = createText({ id: 'r', text: 'Hello world', listStyle: 'bullet' })
    styleRange(el, 6, 11, { fontWeight: 700, color: '#ff0000', fontFamily: 'Lora' })
    d.pages[0].elements = [el, createText({ id: 'p', text: 'plain' })]
    const box = document.createElement('div')
    box.innerHTML = renderPageMarkup(d, 0, () => null)
    const spans = Array.from(box.querySelectorAll<HTMLElement>('[data-el-id="r"] [data-run]'))
    expect(spans.map((s) => s.textContent)).toEqual(['Hello ', 'world'])
    expect(spans[1].style.fontWeight).toBe('700')
    expect(spans[1].style.color).toBe('rgb(255, 0, 0)')
    expect(spans[1].style.fontFamily).toContain('Lora')
    // the marker stays outside the runs; plain text has no run spans
    expect(box.querySelector('[data-el-id="r"]')!.textContent).toContain('•')
    expect(box.querySelector('[data-el-id="p"] [data-run]')).toBeNull()
  })

  it('a run link is an inline anchor around its own words', () => {
    const d = doc()
    const el = createText({ id: 'c', text: 'Call +31 10 465 3995 today.' })
    styleRange(el, 5, 20, { href: 'tel:+31104653995' })
    d.pages[0].elements = [el]
    const box = document.createElement('div')
    box.innerHTML = renderPageMarkup(d, 0, () => null)
    const a = box.querySelector<HTMLElement>('[data-el-id="c"] a[href="tel:+31104653995"]')!
    expect(a.textContent).toBe('+31 10 465 3995')
    // the words stay in the line: a block anchor would break it around them
    expect(a.style.display).toBe('inline')
  })

  it.each(['textArchUp', 'textInflate'])(
    'a run link in curved text (%s) is one SVG anchor around its words',
    (preset) => {
      const d = doc()
      const el = createText({ id: 'c', text: 'See our site and slide two', warp: { preset } })
      styleRange(el, 4, 12, { href: 'https://example.com/' })
      styleRange(el, 17, 26, { href: 'page:p2' })
      d.pages[0].elements = [el]
      const box = document.createElement('div')
      box.innerHTML = renderPageMarkup(d, 0, (id) => `#${id}`)
      const anchors = [...box.querySelectorAll('[data-el-id="c"] a')]
      expect(
        anchors.map((a) => [a.getAttribute('href'), a.textContent!.replace(/\s/g, '')]),
      ).toEqual([
        ['https://example.com/', 'oursite'],
        ['#p2', 'slidetwo'],
      ])
      for (const a of anchors) expect(a.namespaceURI).toBe('http://www.w3.org/2000/svg')
      expect(anchors[0]!.getAttribute('target')).toBe('_blank')
    },
  )

  it('never writes a script link', () => {
    const d = doc()
    d.pages[0].elements = [createText({ id: 'js', link: { url: 'javascript:alert(1)' } })]
    const html = renderPageMarkup(d, 0, () => null)
    expect(html).not.toContain('javascript:')
    expect(html).not.toContain('<a')
  })

  it('a video or audio clip is exported as a playable player, not a poster', () => {
    const d = doc()
    d.pages[0].elements = [
      {
        ...createMedia({
          kind: 'video',
          src: 'assets/1.webm',
          mimeType: 'video/webm',
          poster: 'assets/2.jpg',
        }),
        loop: true,
        volume: 0.4,
      },
      createMedia({ kind: 'audio', src: 'assets/3.wav', mimeType: 'audio/wav' }),
    ]
    const html = renderPageMarkup(d, 0, () => null)
    expect(html).toMatch(/<video[^>]* src="assets\/1\.webm"/)
    expect(html).toMatch(/<video[^>]* controls/)
    expect(html).toMatch(/<video[^>]* loop/)
    expect(html).toMatch(/<video[^>]* poster="assets\/2\.jpg"/)
    expect(html).toMatch(/<video[^>]* data-volume="0\.4"/)
    expect(html).toMatch(/<audio[^>]* src="assets\/3\.wav"/)
    // the editor's play button does nothing outside the editor
    expect(html).not.toContain('data-media-play')
  })

  it("a video's media clip is exported with its offset, rate and mute", () => {
    const d = doc()
    const clip = (kind: 'video' | 'audio') => ({
      ...createMedia({
        kind,
        src: `assets/1.${kind === 'video' ? 'webm' : 'wav'}`,
        mimeType: kind === 'video' ? 'video/webm' : 'audio/wav',
      }),
      clip: { offset: 1500, rate: 2, muted: true as const, fadeIn: 500, fadeOut: 1000 },
      time: { start: 1000, end: 4000 },
    })
    d.pages[0].elements = [clip('video'), clip('audio')]
    const video = renderPageMarkup({ ...d, kind: 'video' }, 0, () => null)
    for (const tag of ['video', 'audio']) {
      expect(video).toMatch(new RegExp(`<${tag}[^>]* data-media-start="1\\.5"`))
      expect(video).toMatch(new RegExp(`<${tag}[^>]* data-playback-rate="2"`))
      expect(video).toMatch(new RegExp(`<${tag}[^>]* muted`))
      // fades in seconds of the clip; the clip ends 3 s later at twice the speed
      expect(video).toMatch(new RegExp(`<${tag}[^>]* data-fade-in="0\\.5"`))
      expect(video).toMatch(new RegExp(`<${tag}[^>]* data-fade-out="1"`))
      expect(video).toMatch(new RegExp(`<${tag}[^>]* data-media-end="7\\.5"`))
    }
    // other kinds ignore the clip
    const design = renderPageMarkup(d, 0, () => null)
    expect(design).not.toMatch(/data-media-start|data-playback-rate|muted|data-fade|data-media-end/)
  })

  it('pictures load from files (no CORS mode, which file:// pages cannot satisfy)', () => {
    const d = doc()
    d.pages[0].elements = [createImage({ src: 'assets/1.png' })]
    const html = renderPageMarkup(d, 0, () => null)
    expect(html).toContain('src="assets/1.png"')
    expect(html).not.toContain('crossorigin')
  })
})

describe('buildHtmlFiles', () => {
  const text = (files: Map<string, string | Uint8Array>, name: string) => files.get(name) as string

  function deck() {
    const d = doc()
    d.kind = 'deck'
    d.name = 'Quarterly <review>'
    d.pages[0].elements = [
      createText({
        text: 'Hello',
        fontFamily: 'Inter',
        animation: { effect: 'fly-up', duration: 600, delay: 0, trigger: 'auto', order: 0 },
      }),
      createText({ id: 'jump', text: 'Go', link: { page: d.pages[2].id } }),
    ]
    d.pages[1].transition = { effect: 'fade', duration: 500 }
    return d
  }

  it('deck: one index.html with every slide, the player and keyboard paging', () => {
    const font = {
      family: 'Inter',
      path: 'inter/a.woff2',
      weight: [100, 900] as [number, number],
      range: 'U+0000-00FF',
      mime: 'font/woff2' as const,
      bytes: new Uint8Array([1]),
    }
    const license = { path: 'inter/OFL.txt', bytes: new Uint8Array([2]) }
    const files = buildHtmlFiles(deck(), undefined, {
      fonts: [font],
      licenses: [license],
      missing: [],
    })
    expect([...files.keys()].sort()).toEqual([
      'README.md',
      'fonts/fonts.css',
      'fonts/inter/OFL.txt',
      'fonts/inter/a.woff2',
      'index.html',
      'tokens.css',
    ])
    expect(text(files, 'fonts/fonts.css')).toContain('src:url("inter/a.woff2")')
    const html = text(files, 'index.html')
    expect(html.match(/<section class="artboard-slide"/g)).toHaveLength(3)
    // the slide's fly-up travels as compiled keyframes, played by the inlined player
    expect(html).toMatch(
      /"effect":"fly-up"[^}]*"kind":"entrance","rm":"fade","kf":\[\{"o":0,"opacity":0,"x":0,"y":120\}/,
    )
    expect(html).toContain('function artboardPlayer')
    expect(html).toContain('function reduceTimeline')
    expect(html).toContain('ArrowRight')
    expect(html).toContain('href="#3"')
    // fonts are files inside the export, never a third-party request
    expect(html).toContain('<link rel="stylesheet" href="fonts/fonts.css">')
    expect(html).not.toMatch(/googleapis|gstatic/)
    expect(html).toContain('<title>Quarterly &lt;review&gt;</title>')
  })

  it('an exported deck follows a slide-step link', () => {
    const d = deck()
    d.pages[0]!.elements[0]!.link = { show: 'last' }
    const html = text(buildHtmlFiles(d), 'index.html')
    expect(html).toContain('href="#last"')
    // the runtime turns the step into its own move
    expect(html).toContain("step === 'last'")
  })

  it('an exported deck follows Last Slide Viewed and End Show links', () => {
    const d = deck()
    d.pages[0]!.elements[0]!.link = { show: 'last-viewed' }
    d.pages[1]!.elements = [createText({ text: 'End', link: { show: 'end' } })]
    const html = text(buildHtmlFiles(d), 'index.html')
    expect(html).toContain('href="#last-viewed"')
    expect(html).toContain('href="#end"')
    expect(html).toContain("step === 'last-viewed'")
    expect(html).toContain("step === 'end'")
  })

  it('hidden slides are skipped when presenting', () => {
    const d = deck()
    d.pages[1].hidden = true
    const html = text(buildHtmlFiles(d), 'index.html')
    expect(html.match(/<section class="artboard-slide"/g)).toHaveLength(2)
    // the third slide is now the second
    expect(html).toContain('href="#2"')
    expect(html).not.toContain('href="#3"')
    expect(stepShown(d.pages, 0, 1)).toBe(2)
    expect(stepShown(d.pages, 2, -1)).toBe(0)
    expect(stepShown(d.pages, 2, 1)).toBe(2)
  })

  it('site: one file per page, navigation points at the other files, scaled to the window', () => {
    const d = doc()
    d.kind = 'site'
    d.pages[1].name = 'About'
    d.pages[1].height = 2400
    d.pages[0].elements = [createText({ text: 'About', link: { page: d.pages[1].id } })]
    const files = buildHtmlFiles(d)
    expect([...files.keys()].sort()).toEqual([
      'README.md',
      'about.html',
      'index.html',
      'page-3.html',
      'tokens.css',
    ])
    expect(text(files, 'index.html')).toContain('href="about.html"')
    // fit to the width without the vertical scrollbar (the body's container width), in CSS,
    // never scroll sideways
    expect(text(files, 'index.html')).toContain('body{container-type:inline-size}')
    expect(text(files, 'index.html')).toContain('tan(atan2(100cqw,')
    expect(text(files, 'index.html')).toMatch(/html\{overflow-x:hidden\}/)
    // scroll reveal: one scroll read a frame against the measured places (motion.md, 9.7)
    expect(text(files, 'about.html')).toContain('var REVEAL = ')
    expect(text(files, 'about.html')).not.toContain('IntersectionObserver')
  })

  it('app: an overview of every screen plus one file per screen', () => {
    const d = doc()
    d.kind = 'app'
    d.pages[0].name = 'Home'
    d.pages[1].name = 'Search'
    const files = buildHtmlFiles(d)
    expect(files.has('screen-1-home.html')).toBe(true)
    expect(files.has('screen-2-search.html')).toBe(true)
    expect(files.has('screen-3-page-3.html')).toBe(true)
    const index = text(files, 'index.html')
    expect(index.match(/<iframe/g)).toHaveLength(3)
    expect(index).toContain('screen-2-search.html')
  })

  it('design: one file per page', () => {
    const d = doc()
    d.kind = 'design'
    const files = buildHtmlFiles(d)
    expect(['index.html', 'page-2.html', 'page-3.html'].every((f) => files.has(f))).toBe(true)
  })

  it('a texture exports to HTML as a CSS-tiled background with no script', () => {
    const spec = {
      kind: 'linen',
      seed: 4,
      scale: 0.5,
      contrast: 0.5,
      blend: 'multiply',
      opacity: 0.6,
      base: '#d9c7a3',
    } as const
    for (const kind of ['design', 'site'] as const) {
      const d = createDocument({ width: 800, height: 600 })
      d.kind = kind
      d.pages[0].backgroundImage = textureFill({ ...spec, kind: 'paper' })
      d.pages[0].elements = [
        createShape({ id: 'frame', width: 400, height: 300, fillImage: textureFill(spec) }),
        createShape({ id: 'dot', shapeId: 'circle', fillImage: textureFill(spec) }),
      ]
      const html = String(buildHtmlFiles(d).get('index.html'))
      // the textures add no script: the page's scripts are those of the same page without them
      const scripts = (h: string) => h.match(/<script[\s\S]*?<\/script>/gi) ?? []
      const plain = structuredClone(d)
      delete plain.pages[0].backgroundImage
      for (const el of plain.pages[0].elements) if (el.type === 'shape') delete el.fillImage
      expect(scripts(html), kind).toEqual(scripts(String(buildHtmlFiles(plain).get('index.html'))))
      expect(html).not.toMatch(/<script[^>]*src=/i)
      // the page and the frame: CSS tiles of the PNG at the tile's size
      expect(html).toMatch(/data-bg-image="tile"[^>]*background-image: ?url\(&quot;data:image\/png/)
      const box = document.createElement('div')
      box.innerHTML = html.slice(html.indexOf('<body'))
      const tiles = box.querySelector<HTMLElement>('[data-el-id="frame"] [data-fill-tile]')!
      expect(tiles.style.backgroundImage).toContain('data:image/png;base64,')
      expect(tiles.style.backgroundSize).toBe('128px 128px')
      expect(tiles.style.backgroundRepeat).toBe('repeat')
      expect(
        box.querySelector('[data-el-id="frame"] path[data-shape-d]')!.getAttribute('fill'),
      ).toBe('none')
      // another outline keeps its SVG pattern of the same tile
      expect(box.querySelector('[data-el-id="dot"] pattern image')).not.toBeNull()
    }
  })

  it("a texture on a freeform outline keeps its SVG pattern, not the box's CSS tiles", () => {
    const spec = {
      kind: 'linen',
      seed: 4,
      scale: 0.5,
      contrast: 0.5,
      blend: 'multiply',
      opacity: 0.6,
      base: '#d9c7a3',
    } as const
    const d = createDocument({ width: 800, height: 600 })
    d.kind = 'site'
    d.pages[0].elements = [
      createShape({
        id: 'tri',
        width: 400,
        height: 300,
        path: 'M 50 0 L 100 100 L 0 100 Z',
        fillImage: textureFill(spec),
      }),
    ]
    const html = String(buildHtmlFiles(d).get('index.html'))
    const box = document.createElement('div')
    box.innerHTML = html.slice(html.indexOf('<body'))
    expect(box.querySelector('[data-el-id="tri"] [data-fill-tile]')).toBeNull()
    expect(box.querySelector('[data-el-id="tri"] pattern image')).not.toBeNull()
  })

  it('tokens.css and README describe colors, fonts and pages', () => {
    const d = deck()
    d.pages[0].background = '#123456'
    const files = buildHtmlFiles(d)
    expect(text(files, 'tokens.css')).toContain('--color-1:')
    expect(text(files, 'tokens.css')).toContain("--font-1: 'Inter'")
    const readme = text(files, 'README.md')
    expect(readme).toContain('#123456')
    expect(readme).toContain('Inter')
    expect(readme).toMatch(/Page 1/)
    expect(readme).toMatch(/agent/i)
    expect(readme).toContain('Exported from [GladOffice](https://gladoffice.com/) as')
  })

  it('a hostile font family cannot break out of tokens.css', () => {
    const d = deck()
    const family =
      "x', sans-serif; } body { background: url(https://evil.example/t.png) } :root { --z: 'y"
    d.pages[0].elements.push(createText({ text: 'x', fontFamily: family }))
    const css = text(buildHtmlFiles(d), 'tokens.css')
    expect(css).toContain("--font-1: 'Inter'")
    expect(css).not.toContain('evil.example')
  })

  it('a hostile background color cannot break out of the page styles', () => {
    const d = doc()
    d.kind = 'site'
    d.pages[0].background = '</style><script>alert(1)</script>'
    const html = text(buildHtmlFiles(d), 'index.html')
    const parsed = new DOMParser().parseFromString(html, 'text/html')
    // only the page's own runtime script
    expect(parsed.querySelectorAll('script')).toHaveLength(1)
    expect(parsed.querySelector('script')?.textContent).not.toContain('alert(1)')
  })

  it('pictures become files next to the pages', () => {
    const d = doc()
    d.kind = 'design'
    d.pages[0].elements = [createImage({ src: PNG })]
    const files = buildHtmlFiles(d)
    expect(files.get('assets/1.png')).toBeInstanceOf(Uint8Array)
    expect(text(files, 'index.html')).toContain('src="assets/1.png"')
  })
})

describe('exportHtml', () => {
  // the first export loads the font URL table (thousands of entries; slow under vitest)
  it('zips the files', { timeout: 60_000 }, async () => {
    const d = doc()
    const blob = await exportHtml(d, undefined, { format: 'folder' })
    const { unzipSync } = await import('fflate')
    const entries = unzipSync(new Uint8Array(await blob.arrayBuffer()))
    expect(Object.keys(entries)).toContain('index.html')
  })
})

describe('HTML export language (docs/spec/editors.md, HTML export language)', () => {
  const written = (words: string, kind: 'deck' | 'site' | 'app' | 'design') => {
    const d = createDocument({ width: 800, height: 600 })
    d.pages.push(createPage())
    d.kind = kind
    d.pages[0].elements = [createText({ text: words })]
    d.pages[1].elements = [createText({ text: words })]
    return d
  }
  const htmlTags = (files: Map<string, string | Uint8Array>) =>
    [...files.keys()]
      .filter((path) => path.endsWith('.html'))
      .map((path) => (files.get(path) as string).match(/<html[^>]*>/)?.[0])

  it('the HTML export declares the language of a Chinese, an Arabic and an English design', () => {
    const cases = [
      ['春节快乐，万事如意，欢迎光临我们的新店', '<html lang="zh">'],
      ['مرحبا بكم في معرض الكتاب السنوي', '<html lang="ar" dir="rtl">'],
      ['Join us for a night of music and good food', '<html lang="en">'],
    ] as const
    for (const kind of ['deck', 'site', 'app', 'design'] as const)
      for (const [words, tag] of cases) {
        const tags = htmlTags(buildHtmlFiles(written(words, kind), kind, undefined, 'fr'))
        expect(tags.length, kind).toBeGreaterThan(0)
        for (const t of tags) expect(t, `${kind}: ${words}`).toBe(tag)
      }
  })

  it('the HTML export falls back to the interface language when the text cannot tell', () => {
    expect(
      htmlTags(buildHtmlFiles(written('2026', 'design'), 'design', undefined, 'zh-TW')),
    ).toEqual(['<html lang="zh-TW">', '<html lang="zh-TW">'])
    // the pages keep the canvas layout in a right-to-left export
    const html = buildHtmlFiles(written('مرحبا بكم في معرض الكتاب السنوي', 'deck'), 'deck')
    expect(html.get('index.html')).toContain('data-artboard-page="" dir="ltr"')
  })
})

describe('motion in the HTML export (docs/spec/motion.md, 9.7)', () => {
  const fx = (effect: string, extra: Record<string, unknown> = {}) =>
    ({ effect, duration: 600, delay: 0, trigger: 'auto', order: 0, ...extra }) as never
  const html = (files: Map<string, string | Uint8Array>, name = 'index.html') =>
    files.get(name) as string

  it('the highlight, the underline and the tape stay in the final state', () => {
    const d = doc()
    d.kind = 'design'
    d.pages[0].elements = [
      createText({ text: 'Marked', animation: fx('highlighter') }),
      createText({ text: 'Lined', animation: fx('underline-draw') }),
      createImage({ src: PNG, animation: fx('tape') }),
    ]
    const page = html(buildHtmlFiles(d))
    expect(page.match(/data-motion-part="mark"/g)?.length).toBe(2)
    expect(page.match(/background-size: ?100% 100%/g)?.length).toBe(2)
    expect(page).toMatch(/data-motion-part="tape"/)
  })

  it('a route has its follower, waiting unseen; a sheen waits outside its element', () => {
    const d = doc()
    d.kind = 'design'
    d.pages[0].elements = [
      createShape({ animation: fx('route-draw', { duration: 1600 }) }),
      createShape({ animation: fx('sheen', { duration: 900 }) }),
    ]
    const page = html(buildHtmlFiles(d))
    expect(page).toMatch(/data-motion-part="follower"[^>]*opacity: 0/)
    expect(page).toMatch(/data-motion-part="sheen"[^>]*translate: 100% 0/)
  })

  it('a twelve-second loop plays once with no pause toggle', () => {
    const d = doc()
    d.kind = 'site'
    d.pages[0].elements = [
      createShape({ animation: fx('float', { trigger: 'loop', duration: 12000 }) }),
    ]
    const page = html(buildHtmlFiles(d))
    expect(page).toContain('var PAUSE = null')
    expect(page).not.toContain('function artboardPause')
    const timeline = JSON.parse(/var TIMELINE = (.*);\n/.exec(page)![1]!)
    expect(timeline.loops[0].reps).toBe(1)
  })

  it('a website whose loops are short has no pause toggle', () => {
    const d = doc()
    d.kind = 'site'
    d.pages[0].elements = [
      createShape({ animation: fx('wiggle', { trigger: 'loop', duration: 600 }) }),
      createShape({ animation: fx('float', { trigger: 'loop', duration: 5000 }) }),
    ]
    const page = html(buildHtmlFiles(d))
    expect(page).toContain('var PAUSE = null')
    expect(page).not.toContain('artboard-pause')
    expect(page).not.toContain('function artboardPause')
    // the loops play a few periods and rest
    const timeline = JSON.parse(/var TIMELINE = (.*);\n/.exec(page)![1]!)
    expect(timeline.loops.map((l: { reps: number }) => l.reps)).toEqual([3, 1])
  })

  it('the exported page carries the shader runtime only when a page uses it', () => {
    const d = doc()
    d.kind = 'site'
    d.pages[0].elements = [
      createShape({ animation: fx('shader-bg', { trigger: 'loop', duration: 20000 }) }),
    ]
    d.pages[1].elements = [
      { ...createText({ text: 'Glyph' }), animation: fx('axis-lens', { trigger: 'hover' }) },
    ]
    const files = buildHtmlFiles(d)
    // the shader's runtime and its preset's source, beside the pieces; no lens on this page
    expect(html(files)).toContain('var motionShader = (function artboardShader')
    expect(html(files)).toContain('vec3 shade(vec2 uv, float asp)')
    expect(html(files)).not.toContain('motionLens =')
    // its still frame is not in the markup: the gradient stays under the live canvas
    expect(html(files)).not.toContain('data-shader-still')
    // the shape draws its preset's designed gradient (aurora: the horizon colour first)
    expect(html(files)).toMatch(/<linearGradient[^>]*>\s*<stop offset="0%?" stop-color="#1d3b4f"/)
    const second = [...files.keys()].find((k) => k.endsWith('.html') && k !== 'index.html')!
    expect(html(files, second)).toContain('var motionLens = (function artboardLens')
    expect(html(files, second)).not.toContain('artboardShader')
  })

  it('a document whose motion all ends exports no pause toggle', { timeout: 60_000 }, async () => {
    const d = doc()
    d.kind = 'site'
    d.pages[0].elements = [
      createText({ text: '欢迎来到我们的花园，春天的花开得正好。' }),
      createShape({ animation: fx('float', { trigger: 'loop', duration: 12000 }) }),
    ]
    const files = await exportHtmlFiles(d)
    expect(html(files)).toContain('var PAUSE = null')
  })
})

describe('scroll motion and in-page links in the HTML export (docs/spec/motion.md, 9.11)', () => {
  const fx = (effect: string, extra: Record<string, unknown> = {}) =>
    ({ effect, duration: 1000, delay: 0, trigger: 'scroll', order: 0, ...extra }) as never
  const html = (files: Map<string, string | Uint8Array>, name = 'index.html') =>
    files.get(name) as string

  it('the scroll module is exported only when a page uses it', () => {
    const d = doc()
    d.kind = 'site'
    d.pages[0].elements = [createText({ text: 'Hero', animation: fx('scroll-fade') })]
    d.pages[1].elements = [createImage({ src: PNG, animation: fx('scroll-parallax') })]
    const files = buildHtmlFiles(d)
    expect(html(files)).toContain('var artboardScroll = ')
    expect(html(files)).toContain('var scrollMath = ')
    expect(html(files, 'page-2.html')).not.toContain('var artboardScroll = ')
    // in-page links scroll smoothly at full motion, except screen arrivals
    expect(html(files)).toContain("go(to, MOTION === 'full' && !query)")
  })

  it('an in-page link is an anchor and its target has the id', () => {
    const d = doc()
    d.kind = 'site'
    const section = {
      ...createShape({ id: 'contact form', y: 400 }),
      type: 'group',
      role: 'section',
      children: [],
    } as unknown as GroupElement
    d.pages[0].elements = [
      createText({
        id: 'nav',
        text: 'Contact',
        link: { page: d.pages[0].id, element: 'contact form' },
      }),
      section,
    ]
    d.pages[1].elements = [
      createText({
        id: 'back',
        text: 'Contact',
        link: { page: d.pages[0].id, element: 'contact form' },
      }),
    ]
    const files = buildHtmlFiles(d)
    const home = new DOMParser().parseFromString(html(files), 'text/html')
    expect(home.querySelector('a[data-el-id="nav"]')?.getAttribute('href')).toBe('#s-contact_form')
    expect(home.getElementById('s-contact_form')?.getAttribute('data-el-id')).toBe('contact form')
    expect(home.querySelector('[data-link-element]')).toBeNull()
    const other = new DOMParser().parseFromString(html(files, 'page-2.html'), 'text/html')
    expect(other.querySelector('a[data-el-id="back"]')?.getAttribute('href')).toBe(
      'index.html#s-contact_form',
    )
  })

  it('a deck keeps a link to an element as a link to its slide', () => {
    const d = doc()
    d.kind = 'deck'
    d.pages[0].elements = [
      createText({ id: 'go', text: 'Go', link: { page: d.pages[2].id, element: 'x' } }),
    ]
    const page = html(buildHtmlFiles(d))
    expect(page).toMatch(
      /<a[^>]*data-el-id="go"[^>]*href="#3"|<a[^>]*href="#3"[^>]*data-el-id="go"/,
    )
  })
})

describe('nav states in the HTML export (docs/spec/motion.md, 9.30)', () => {
  it('the nav-state rules are exported only when a page uses them', () => {
    const d = doc()
    d.kind = 'site'
    d.pages[0].elements = [
      createText({
        text: 'Home',
        link: { page: d.pages[0].id },
        navState: { style: 'bar', active: true },
      }),
      createText({ text: 'Menu', link: { page: d.pages[1].id }, navState: { style: 'bar' } }),
    ]
    const files = buildHtmlFiles(d)
    const home = files.get('index.html') as string
    expect(home).toContain('data-nav="bar" data-nav-on=""')
    // the hover rules find the runs inside the link's anchor
    expect(home).toMatch(/<a [^>]*href="menu\.html"(?:(?!<\/a>)[\s\S])*data-nav="bar"/)
    expect(home).toMatch(/:is\(a:hover,a:focus-visible\) \[data-nav=bar\]:not\(\[data-nav-on\]\)/)
    expect(files.get('menu.html') as string).not.toContain('[data-nav=bar]')
  })
})

describe('app transitions in the HTML export (docs/spec/motion.md, 9.12)', () => {
  const html = (files: Map<string, string | Uint8Array>, name: string) => files.get(name) as string
  const app = () => {
    const d = createDocument({ width: 400, height: 800 })
    d.kind = 'app'
    d.pages.push(createPage(), createPage())
    d.pages.forEach((p, i) => (p.name = ['Home', 'List', 'Detail'][i]))
    const [home, list, detail] = d.pages
    list.transition = { effect: 'shared-axis', duration: 300, params: { axis: 'y' } }
    detail.transition = { effect: 'container-transform', duration: 360 }
    home.elements = [
      createShape({ id: 'go', x: 0, y: 0, width: 100, height: 50, link: { page: list.id } }),
      createShape({
        id: 'card',
        x: 40,
        y: 200,
        width: 320,
        height: 160,
        link: { page: detail.id },
      }),
    ]
    detail.elements = [createShape({ id: 'back', link: { page: home.id } })]
    return d
  }

  it('an exported app plays its arrival and Present passes it', () => {
    const files = buildHtmlFiles(app())
    const home = html(files, 'screen-1-home.html')
    // the links carry the transition the next screen arrives with
    expect(home).toContain('href="screen-2-list.html?tr=shared-axis-y&amp;ms=300"')
    expect(home).toContain(
      'href="screen-3-detail.html?tr=container-transform&amp;ms=360&amp;box=25,10,55,10"',
    )
    // going back from the detail: the back form of its own transition
    const detail = html(files, 'screen-3-detail.html')
    expect(detail).toContain('href="screen-1-home.html?tr=container-transform-back&amp;ms=360"')
    // each screen carries the forms its links bring, and only those
    const list = html(files, 'screen-2-list.html')
    expect(list).toContain('@keyframes artboard-tr-shared-axis-y{')
    expect(list).toContain('.artboard-arrive-shared-axis-y{')
    expect(list).not.toContain('artboard-tr-container-transform')
    expect(detail).toContain('var(--ct-t,38%)')
    expect(html(files, 'screen-1-home.html')).toContain(
      '.artboard-arrive-container-transform-back{',
    )
    // the runtime reads the query, or Present's data-arrive
    expect(home).toContain("getAttribute('data-arrive')")
    const shown = arriving(list, '?tr=shared-axis-y&ms=300')
    expect(shown).toMatch(/<html data-arrive="tr=shared-axis-y&amp;ms=300"/)
    expect(arriving(list, '')).toBe(list)
    expect(arriving(list, '?tr="><script>')).toBe(list)
  })

  it('websites have no arrivals; a deck plays the form its params pick', () => {
    const site = app()
    site.kind = 'site'
    const files = buildHtmlFiles(site)
    expect([...files.values()].some((f) => typeof f === 'string' && f.includes('?tr='))).toBe(false)
    const deck = app()
    deck.kind = 'deck'
    expect(html(buildHtmlFiles(deck), 'index.html')).toContain(
      'data-transition="artboard-tr-shared-axis-y 300ms cubic-bezier(0.2,0,0,1) both"',
    )
  })
})

describe('sounds in the HTML export (docs/spec/sound-effects.md)', () => {
  it('the deck HTML export carries the sounds it uses and plays them only after a gesture', () => {
    const wav = { name: 'Bell 1.wav', src: `data:audio/wav;base64,${btoa('RIFFxxxxWAVE')}` }
    const d = { ...doc(), kind: 'deck' as const }
    d.pages[0]!.transitionSound = 'coin'
    d.pages[1]!.elements = [
      createShape({
        animation: {
          effect: 'fade',
          duration: 400,
          delay: 0,
          trigger: 'auto',
          order: 0,
          sound: wav,
        },
      }),
    ]
    d.pages[2]!.transitionSound = 'coin'
    const files = buildHtmlFiles(d)
    const coin = files.get('sounds/coin.wav') as Uint8Array
    expect(String.fromCharCode(...coin.subarray(0, 4))).toBe('RIFF')
    const own = [...files.keys()].filter((k) => k.startsWith('sounds/file-'))
    expect(own).toHaveLength(1)
    expect(new TextDecoder().decode(files.get(own[0]!) as Uint8Array)).toBe('RIFFxxxxWAVE')
    expect([...files.keys()].filter((k) => k.startsWith('sounds/'))).toHaveLength(2)
    const html = files.get('index.html') as string
    expect(html).toContain('data-sound="coin"')
    expect(html).toContain('"coin":"sounds/coin.wav"')
    expect(html).toContain('pointerdown')
    // a website carries none
    const site = buildHtmlFiles({ ...d, kind: 'site' })
    expect([...site.keys()].some((k) => k.startsWith('sounds/'))).toBe(false)
  })
})
