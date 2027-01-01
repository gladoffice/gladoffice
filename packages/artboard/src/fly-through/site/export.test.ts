// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The fly-through in the HTML export (docs/spec/fly-through.md, 5), with a test kind.
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { projectExport } from '../../export/dialog-exports'
import {
  createDocument,
  createGroup,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { exportHtmlFiles, htmlPageFiles } from '../../export/html/bundle'
import { placeholderKind } from '../placeholder'
import { withFlyThrough } from './export'
import {
  readFlyThroughBlocks,
  readFlyThroughData,
  startFlyThrough,
  type FlyThroughData,
  type SlideEventDetail,
} from './runtime'
import type { FlyThroughKindModule } from '../kind'

// the kinds' own stills need a canvas (the road) or are SVG kept inline (the strip)
vi.mock('../load', async () => {
  const { placeholderKind } = await import('../placeholder')
  return { loadFlyThroughKind: async () => placeholderKind }
})

// a test kind with a fixed still: the real kinds draw with a canvas (a road) or as SVG (a
// strip); the exports' handling of each still's type is what these tests check
const testKind = vi.hoisted(() => ({ still: '' }))
vi.mock('../load', async () => {
  const { placeholderKind } = await import('../placeholder')
  return {
    loadFlyThroughKind: async () => ({
      ...placeholderKind,
      still: async () =>
        testKind.still ||
        (await placeholderKind.still({} as never, {} as never, 0, { width: 1, height: 1 })),
    }),
  }
})

function deck(): ArtboardDocument {
  const doc = { ...createDocument({ width: 800, height: 450 }), kind: 'deck' as const }
  doc.pages = [0, 1, 2].map((i) => ({
    ...createPage(),
    hidden: i === 1,
    elements: [createText({ text: `Slide ${i + 1}` })],
    transition: { effect: 'fade' as const, duration: 500 },
  }))
  doc.flyThrough = { kind: 'strip', theme: 'meadow' }
  return doc
}

const script = vi.fn(async (kind: string) => `/* fly-through-${kind} */`)

describe('the fly-through in the HTML export', () => {
  it('the HTML export writes the fly-through runtime for its kind only and stills behind every slide', async () => {
    const doc = deck()
    const files = await exportHtmlFiles(doc, 'deck')
    const index = files.get('index.html') as string
    // each shown slide draws its stop's still behind its elements, as a file of the export
    const page = new DOMParser().parseFromString(index, 'text/html')
    const stills = [...page.querySelectorAll('.artboard-slide [data-fly-through-still]')]
    expect(stills.map((img) => img.getAttribute('src'))).toEqual([
      'assets/fly-through-1.png',
      'assets/fly-through-2.png',
    ])
    expect(files.has('assets/fly-through-2.png')).toBe(true)
    // the fly-through's move replaces the slides' transitions
    expect(page.querySelector('.artboard-slide[data-transition]')).toBeNull()

    const folder = await withFlyThrough(
      files,
      doc,
      'deck',
      false,
      htmlPageFiles(doc, 'deck'),
      script,
    )
    expect([...folder.keys()].filter((k) => k.startsWith('js/fly-through-'))).toEqual([
      'js/fly-through-strip.js',
    ])
    expect(script).toHaveBeenCalledWith('strip')
    const html = folder.get('index.html') as string
    expect(html).toContain('<script type="module" src="js/fly-through-strip.js"></script>')
    const data = readFlyThroughData(new DOMParser().parseFromString(html, 'text/html'))!
    expect(data).toMatchObject({
      host: 'deck',
      width: 800,
      height: 450,
      flyThrough: doc.flyThrough,
    })
    expect(data.stops.map((s) => s.id)).toEqual([doc.pages[0]!.id, doc.pages[2]!.id])
    // the shown slides' fills, painted under the live layer
    expect(data.fills).toEqual(['#ffffff', '#ffffff'])

    // a single file inlines the runtime
    const single = await withFlyThrough(
      new Map([['index.html', index]]),
      doc,
      'deck',
      true,
      ['index.html'],
      script,
    )
    expect(single.get('index.html')).toContain(
      '<script type="module">/* fly-through-strip */</script>',
    )
    expect([...single.keys()]).toEqual(['index.html'])
  })

  it("an exported deck on a 2D canvas writes the world's and the canvas's runtimes, the canvas over the world", async () => {
    const doc = deck()
    doc.flyThrough = {
      kind: 'road',
      theme: 'sunset',
      slides: 'canvas',
      stops: { [doc.pages[2]!.id]: { duration: 300 } },
      decorations: [{ element: createShape({ id: 'sun', shapeId: 'circle' }) }],
    }
    const files = await exportHtmlFiles(doc, 'deck')
    const out = await withFlyThrough(files, doc, 'deck', false, ['index.html'], script)
    for (const name of ['canvas', 'road']) expect(out.has(`js/fly-through-${name}.js`)).toBe(true)
    const html = new DOMParser().parseFromString(out.get('index.html') as string, 'text/html')
    expect(
      [...html.querySelectorAll('script[src*="fly-through-"]')].map((el) => el.getAttribute('src')),
    ).toEqual(['js/fly-through-canvas.js', 'js/fly-through-road.js'])
    const data = readFlyThroughData(html)!
    expect(data.art?.sun).toContain('<svg')

    // Load the exported canvas module first, then start a world in the exported deck.
    document.body.replaceChildren(...html.body.childNodes)
    await import('./canvas')
    const world: FlyThroughKindModule = {
      ...placeholderKind,
      mount(host, ...args) {
        host.dataset.testWorld = 'road'
        return placeholderKind.mount(host, ...args)
      },
    }
    startFlyThrough(world, undefined, 'road')
    const layer = document.querySelector('.gladoffice-fly-through-layer')!
    const [back, front] = [...layer.children]
    expect(back?.getAttribute('data-test-world')).toBe('road')
    expect(front?.querySelector('[data-decoration="sun"] svg')).toBeTruthy()
    const cards = [...front!.querySelectorAll<HTMLElement>('[data-board]')]
    expect(cards).toHaveLength(2)
    const before = cards[0]!.style.transform
    const held: Promise<unknown>[] = []
    const detail: SlideEventDetail = { from: 0, to: 1, how: 'forward', hold: (p) => held.push(p) }
    document.dispatchEvent(new CustomEvent('gladoffice:slide', { detail }))
    const slide = document.querySelector<HTMLElement>('.artboard-slide')!
    await vi.waitFor(() => {
      expect(cards[0]!.style.transform).not.toBe(before)
      expect(slide.style.transform).toBe(cards[0]!.style.transform)
    })
    await Promise.all(held)
  })

  it('an exported flat deck retains its transitions and paints its fills under the live layer', async () => {
    const doc = deck()
    doc.flyThrough!.slides = 'flat'
    const files = await exportHtmlFiles(doc, 'deck')
    const out = await withFlyThrough(files, doc, 'deck', false, ['index.html'], script)
    const html = out.get('index.html') as string
    expect(html).toContain('data-transition="artboard-tr-fade 500ms')
    expect(html).toContain('.gladoffice-fly-through-live [data-fly-through-still]{display:none}')
    expect(html).toContain(
      '.gladoffice-fly-through-live [data-artboard-page]{background:transparent!important}',
    )
    expect(out.has('js/fly-through-canvas.js')).toBe(false)
  })

  it('the layers runtime is written only for a fly-through with layers, before its kind', async () => {
    const doc = deck()
    doc.flyThrough = { kind: 'canvas', layers: [{ colors: ['#123'] }] }
    const files = await exportHtmlFiles(doc, 'deck')
    const folder = await withFlyThrough(
      files,
      doc,
      'deck',
      false,
      htmlPageFiles(doc, 'deck'),
      script,
    )
    expect([...folder.keys()].filter((k) => k.startsWith('js/fly-through-')).sort()).toEqual([
      'js/fly-through-canvas.js',
      'js/fly-through-layers.js',
    ])
    const html = folder.get('index.html') as string
    expect(html.indexOf('js/fly-through-layers.js')).toBeLessThan(
      html.indexOf('js/fly-through-canvas.js'),
    )
    // without layers, no layers runtime; a platformer carries its own
    for (const flyThrough of [
      { kind: 'canvas' as const },
      { kind: 'strip' as const, theme: 'park' },
    ]) {
      const plain = {
        ...doc,
        flyThrough: {
          ...flyThrough,
          layers: flyThrough.kind === 'strip' ? [{ colors: ['#123'] }] : undefined,
        },
      }
      const out = await withFlyThrough(
        files,
        plain,
        'deck',
        false,
        htmlPageFiles(plain, 'deck'),
        script,
      )
      expect(out.has('js/fly-through-layers.js')).toBe(false)
    }
  })

  it("a strip's SVG still stays a data URL in its img, never a file of the site", async () => {
    testKind.still = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`
    try {
      const files = await exportHtmlFiles(deck(), 'deck')
      const page = new DOMParser().parseFromString(files.get('index.html') as string, 'text/html')
      const srcs = [...page.querySelectorAll('[data-fly-through-still]')].map((i) =>
        i.getAttribute('src'),
      )
      expect(srcs).toEqual([testKind.still, testKind.still])
      expect([...files.keys()].some((k) => k.startsWith('assets/fly-through-'))).toBe(false)
    } finally {
      testKind.still = ''
    }
  })

  it("a video's HTML export puts each scene's still behind it", async () => {
    const doc = { ...deck(), kind: 'video' as const }
    doc.pages = doc.pages.map((p) => ({ ...p, hidden: false }))
    const files = await exportHtmlFiles(doc, 'video')
    const pages = htmlPageFiles(doc, 'video')
    expect(pages).toHaveLength(3)
    const srcs = pages.map((path) => {
      const html = new DOMParser().parseFromString(files.get(path) as string, 'text/html')
      return html.querySelector('[data-fly-through-still]')?.getAttribute('src')
    })
    expect(srcs).toEqual([
      'assets/fly-through-1.png',
      'assets/fly-through-2.png',
      'assets/fly-through-3.png',
    ])
    expect(files.has('assets/fly-through-3.png')).toBe(true)
    // the scenes are pages: no runtime moves between them
    const out = await withFlyThrough(files, doc, 'video', false, pages, script)
    expect([...out.keys()].some((k) => k.startsWith('js/fly-through-'))).toBe(false)
  })

  it('a deck without a fly-through writes nothing of it', async () => {
    const doc = { ...deck(), flyThrough: undefined }
    const files = await exportHtmlFiles(doc, 'deck')
    expect(files.get('index.html')).not.toContain('data-fly-through-still')
    const out = await withFlyThrough(files, doc, 'deck', false, ['index.html'], script)
    expect([...out.keys()].some((k) => k.startsWith('js/fly-through-'))).toBe(false)
  })

  it("a website page gets a sticky backdrop with its first section's still and every section's still", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const sections = [0, 1].map((i) => ({ ...createShape(), role: 'section' as const, y: i * 900 }))
    doc.pages = [{ ...createPage(), elements: sections, height: 1800 }]
    doc.pages[0]!.flyThrough = { kind: 'road', theme: 'neon' }
    const files = new Map<string, string | Uint8Array>([
      ['index.html', '<!doctype html><html><head></head><body><main></main></body></html>'],
    ])
    const out = await withFlyThrough(files, doc, 'site', false, ['index.html'], script)
    const html = out.get('index.html') as string
    const page = new DOMParser().parseFromString(html, 'text/html')
    expect(page.body.firstElementChild!.className).toBe('gladoffice-fly-through-backdrop')
    const data = readFlyThroughData(page) as FlyThroughData
    expect(data.stills).toEqual(['assets/fly-through-1-1.png', 'assets/fly-through-1-2.png'])
    expect(page.querySelector('.gladoffice-fly-through-backdrop img')!.getAttribute('src')).toBe(
      data.stills![0],
    )
    expect([...out.keys()]).toContain('js/fly-through-road.js')
  })

  it.each([
    ['astro', 'src/pages/index.astro', 'public/'],
    ['hugo', 'layouts/page-index.html', 'static/'],
  ] as const)(
    'the stills are in the %s project by the names its page has',
    async (framework, path, served) => {
      vi.stubGlobal('fetch', async () => new Response('/* runtime */'))
      const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
      doc.pages[0]!.elements = [{ ...createShape(), role: 'section' }]
      doc.pages[0]!.flyThrough = { kind: 'road', theme: 'neon' }
      const { blob } = await projectExport(framework, doc, 'Chair', 'site', { uiLang: 'en' })
      vi.unstubAllGlobals()
      const files = unzipSync(new Uint8Array(await blob.arrayBuffer()))
      const page = strFromU8(files[path]!)
      const still = /-fly-through-backdrop".*?<img [^>]*src="([^"]+)"/.exec(page)![1]!
      expect(page).toContain(`"stills":["${still}"]`)
      expect(files[served + still]?.length).toBeGreaterThan(0)
    },
  )

  it("an exported website lists a wrapped section's revealing elements through the group", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const heading = createText({ id: 'heading', role: 'heading' })
    const body = createText({ id: 'body' })
    const wrapper = createGroup({ id: 'wrapper', children: [heading, body] })
    const section = createGroup({ id: 'section', role: 'section', children: [wrapper] })
    doc.pages[0]!.elements = [section]
    doc.pages[0]!.flyThrough = {
      kind: 'road',
      theme: 'neon',
      stops: { [section.id]: { reveal: true } },
    }
    const files = await exportHtmlFiles(doc, 'site')
    const out = await withFlyThrough(files, doc, 'site', false, htmlPageFiles(doc, 'site'), script)
    const page = new DOMParser().parseFromString(out.get('index.html') as string, 'text/html')
    const children = page.querySelectorAll(
      '[data-el-id="section"] [data-el-id="wrapper"] [data-el-id]',
    )
    expect(Array.from(children, (el) => el.getAttribute('data-el-id'))).toEqual([
      heading.id,
      body.id,
    ])
    expect(readFlyThroughData(page)?.reveal).toEqual({ 0: [body.id] })
  })

  it("a website page's own fill is painted under its fly-through, never over it", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const sections = [0, 1].map((i) => ({ ...createShape(), role: 'section' as const, y: i * 900 }))
    doc.pages = [{ ...createPage('#e6edf0'), elements: sections, height: 1800 }]
    doc.pages[0]!.flyThrough = { kind: 'road', theme: 'neon' }
    const files = new Map<string, string | Uint8Array>([
      [
        'index.html',
        '<!doctype html><html><head></head><body><div class="artboard-frame"><div class="al-page" data-artboard-page style="background:#e6edf0"></div></div></body></html>',
      ],
    ])
    const out = await withFlyThrough(files, doc, 'site', false, ['index.html'], script)
    document.documentElement.innerHTML = (out.get('index.html') as string).replace(
      /^<!doctype html>/i,
      '',
    )
    // page fill, then the fly-through, then the content: the backdrop carries the fill, the page
    // box over the fly-through is see-through
    const backdrop = document.querySelector<HTMLElement>('.gladoffice-fly-through-backdrop')!
    expect(getComputedStyle(backdrop).backgroundColor).toBe('rgb(230, 237, 240)')
    const pageBox = document.querySelector<HTMLElement>('[data-artboard-page]')!
    expect(getComputedStyle(pageBox).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    document.documentElement.innerHTML = '<head></head><body></body>'
  })

  it("a single file of a multi-page website gets each page's fly-through and each kind's runtime once", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const page = (kind: 'road' | 'strip') => {
      const sections = [0, 1].map((i) => ({
        ...createShape(),
        role: 'section' as const,
        y: i * 900,
      }))
      return {
        ...createPage(),
        elements: sections,
        height: 1800,
        flyThrough: { kind, theme: 'neon' },
      }
    }
    doc.pages = [page('road'), page('strip'), { ...page('road'), flyThrough: undefined }]
    const html =
      '<!doctype html><html><head></head><body>' +
      [1, 2, 3]
        .map((n) => `<section id="html-page-${n}" data-html-page><main></main></section>`)
        .join('') +
      '</body></html>'
    const out = await withFlyThrough(
      new Map([['index.html', html]]),
      doc,
      'site',
      true,
      ['index.html'],
      script,
    )
    expect([...out.keys()]).toEqual(['index.html'])
    const single = new DOMParser().parseFromString(out.get('index.html') as string, 'text/html')
    const roots = [...single.querySelectorAll('[data-html-page]')]
    // each page with a fly-through: its backdrop first in its own root, and its data beside it
    expect(
      roots.map((r) => !!r.querySelector(':scope > .gladoffice-fly-through-backdrop')),
    ).toEqual([true, true, false])
    const blocks = readFlyThroughBlocks(single)
    expect(blocks.map((b) => [b.root, b.data.flyThrough.kind])).toEqual([
      [roots[0], 'road'],
      [roots[1], 'strip'],
    ])
    expect(blocks[0]!.data.stops.map((s) => s.id)).toEqual(doc.pages[0]!.elements.map((e) => e.id))
    // each kind's runtime inlined once, the fly-through's CSS once
    const runtimes = [...single.querySelectorAll('script[type="module"]')].map((s) => s.textContent)
    expect(runtimes).toEqual(['/* fly-through-road */', '/* fly-through-strip */'])
    expect(single.querySelectorAll('style')).toHaveLength(1)
  })

  it('the body pictures load from our own origin and are written into the export', async () => {
    const asked: string[] = []
    const picture = (url: string) => new TextEncoder().encode(`webp of ${url}`)
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(String(url))
      return new Response(picture(String(url)))
    })
    try {
      const doc = deck()
      doc.flyThrough = {
        kind: 'space',
        objects: [
          { id: 'home', body: 'earth', pose: { at: [0, 0, -1000] } },
          { id: 'red', body: 'mars', pose: { at: [400, 0, -1000] } },
        ],
      }
      const files = await exportHtmlFiles(doc, 'deck')
      const dataOf = (html: string) =>
        readFlyThroughData(new DOMParser().parseFromString(html, 'text/html'))!
      const { BODY_MAPS } = await import('../space/bodies/maps')
      // the maps the bodies draw with, from the app's own files: no other address
      const names = ['earth', 'earth-light', 'earth-night', 'mars']
      asked.length = 0
      const folder = await withFlyThrough(files, doc, 'deck', false, ['index.html'], script)
      expect(asked.sort()).toEqual(names.map((n) => BODY_MAPS[n]!).sort())
      for (const url of asked) expect(url).not.toMatch(/^[a-z][a-z\d+.-]*:/i)
      const data = dataOf(folder.get('index.html') as string)
      expect(data.assets).toEqual(
        Object.fromEntries(names.map((n) => [n, `assets/space-${n}.webp`])),
      )
      for (const n of names)
        expect([...(folder.get(`assets/space-${n}.webp`) as Uint8Array)]).toEqual([
          ...picture(BODY_MAPS[n]!),
        ])
      // a single file carries them as data URLs and no file beside it
      const single = await withFlyThrough(
        new Map([['index.html', files.get('index.html')!]]),
        doc,
        'deck',
        true,
        ['index.html'],
        script,
      )
      expect([...single.keys()]).toEqual(['index.html'])
      const inline = dataOf(single.get('index.html') as string).assets!
      expect(Object.keys(inline).sort()).toEqual([...names].sort())
      for (const url of Object.values(inline)) expect(url).toMatch(/^data:image\/webp;base64,/)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})
