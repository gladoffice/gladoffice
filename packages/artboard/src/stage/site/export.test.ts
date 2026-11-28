// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The stage in the HTML export (docs/spec/slides-stage.md, 5), with a test kind.
import { describe, expect, it, vi } from 'vitest'
import {
  createDocument,
  createGroup,
  createPage,
  createShape,
  createText,
} from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { exportHtmlFiles, htmlPageFiles } from '../../export/html/bundle'
import { withStage } from './export'
import { readStageBlocks, readStageData, type StageData } from './runtime'

// the kinds' own stills need a canvas (the road) or are SVG kept inline (the strip)
vi.mock('../load', async () => {
  const { placeholderKind } = await import('../placeholder')
  return { loadStageKind: async () => placeholderKind }
})

// a test kind with a fixed still: the real kinds draw with a canvas (a road) or as SVG (a
// strip); the exports' handling of each still's type is what these tests check
const testKind = vi.hoisted(() => ({ still: '' }))
vi.mock('../load', async () => {
  const { placeholderKind } = await import('../placeholder')
  return {
    loadStageKind: async () => ({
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
  doc.stage = { kind: 'strip', theme: 'meadow' }
  return doc
}

const script = vi.fn(async (kind: string) => `/* stage-${kind} */`)

describe('the stage in the HTML export', () => {
  it('the HTML export writes the stage runtime for its kind only and stills behind every slide', async () => {
    const doc = deck()
    const files = await exportHtmlFiles(doc, 'deck')
    const index = files.get('index.html') as string
    // each shown slide draws its stop's still behind its elements, as a file of the export
    const page = new DOMParser().parseFromString(index, 'text/html')
    const stills = [...page.querySelectorAll('.artboard-slide [data-stage-still]')]
    expect(stills.map((img) => img.getAttribute('src'))).toEqual([
      'assets/stage-1.png',
      'assets/stage-2.png',
    ])
    expect(files.has('assets/stage-2.png')).toBe(true)
    // the stage's move replaces the slides' transitions
    expect(page.querySelector('.artboard-slide[data-transition]')).toBeNull()

    const folder = await withStage(files, doc, 'deck', false, htmlPageFiles(doc, 'deck'), script)
    expect([...folder.keys()].filter((k) => k.startsWith('js/stage-'))).toEqual([
      'js/stage-strip.js',
    ])
    expect(script).toHaveBeenCalledWith('strip')
    const html = folder.get('index.html') as string
    expect(html).toContain('<script type="module" src="js/stage-strip.js"></script>')
    const data = readStageData(new DOMParser().parseFromString(html, 'text/html'))!
    expect(data).toMatchObject({ host: 'deck', width: 800, height: 450, stage: doc.stage })
    expect(data.stops.map((s) => s.id)).toEqual([doc.pages[0]!.id, doc.pages[2]!.id])
    // the shown slides' fills, painted under the live layer
    expect(data.fills).toEqual(['#ffffff', '#ffffff'])

    // a single file inlines the runtime
    const single = await withStage(
      new Map([['index.html', index]]),
      doc,
      'deck',
      true,
      ['index.html'],
      script,
    )
    expect(single.get('index.html')).toContain('<script type="module">/* stage-strip */</script>')
    expect([...single.keys()]).toEqual(['index.html'])
  })

  it('the layers runtime is written only for a stage with layers, before its kind', async () => {
    const doc = deck()
    doc.stage = { kind: 'canvas', layers: [{ colors: ['#123'] }] }
    const files = await exportHtmlFiles(doc, 'deck')
    const folder = await withStage(files, doc, 'deck', false, htmlPageFiles(doc, 'deck'), script)
    expect([...folder.keys()].filter((k) => k.startsWith('js/stage-')).sort()).toEqual([
      'js/stage-canvas.js',
      'js/stage-layers.js',
    ])
    const html = folder.get('index.html') as string
    expect(html.indexOf('js/stage-layers.js')).toBeLessThan(html.indexOf('js/stage-canvas.js'))
    // without layers, no layers runtime; a platformer carries its own
    for (const stage of [{ kind: 'canvas' as const }, { kind: 'strip' as const, theme: 'park' }]) {
      const plain = {
        ...doc,
        stage: { ...stage, layers: stage.kind === 'strip' ? [{ colors: ['#123'] }] : undefined },
      }
      const out = await withStage(files, plain, 'deck', false, htmlPageFiles(plain, 'deck'), script)
      expect(out.has('js/stage-layers.js')).toBe(false)
    }
  })

  it("a strip's SVG still stays a data URL in its img, never a file of the site", async () => {
    testKind.still = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`
    try {
      const files = await exportHtmlFiles(deck(), 'deck')
      const page = new DOMParser().parseFromString(files.get('index.html') as string, 'text/html')
      const srcs = [...page.querySelectorAll('[data-stage-still]')].map((i) =>
        i.getAttribute('src'),
      )
      expect(srcs).toEqual([testKind.still, testKind.still])
      expect([...files.keys()].some((k) => k.startsWith('assets/stage-'))).toBe(false)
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
      return html.querySelector('[data-stage-still]')?.getAttribute('src')
    })
    expect(srcs).toEqual(['assets/stage-1.png', 'assets/stage-2.png', 'assets/stage-3.png'])
    expect(files.has('assets/stage-3.png')).toBe(true)
    // the scenes are pages: no runtime moves between them
    const out = await withStage(files, doc, 'video', false, pages, script)
    expect([...out.keys()].some((k) => k.startsWith('js/stage-'))).toBe(false)
  })

  it('a deck without a stage writes nothing of it', async () => {
    const doc = { ...deck(), stage: undefined }
    const files = await exportHtmlFiles(doc, 'deck')
    expect(files.get('index.html')).not.toContain('data-stage-still')
    const out = await withStage(files, doc, 'deck', false, ['index.html'], script)
    expect([...out.keys()].some((k) => k.startsWith('js/stage-'))).toBe(false)
  })

  it("a website page gets a sticky backdrop with its first section's still and every section's still", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const sections = [0, 1].map((i) => ({ ...createShape(), role: 'section' as const, y: i * 900 }))
    doc.pages = [{ ...createPage(), elements: sections, height: 1800 }]
    doc.pages[0]!.stage = { kind: 'road', theme: 'neon' }
    const files = new Map<string, string | Uint8Array>([
      ['index.html', '<!doctype html><html><head></head><body><main></main></body></html>'],
    ])
    const out = await withStage(files, doc, 'site', false, ['index.html'], script)
    const html = out.get('index.html') as string
    const page = new DOMParser().parseFromString(html, 'text/html')
    expect(page.body.firstElementChild!.className).toBe('gladoffice-stage-backdrop')
    const data = readStageData(page) as StageData
    expect(data.stills).toEqual(['assets/stage-1-1.png', 'assets/stage-1-2.png'])
    expect(page.querySelector('.gladoffice-stage-backdrop img')!.getAttribute('src')).toBe(
      data.stills![0],
    )
    expect([...out.keys()]).toContain('js/stage-road.js')
  })

  it("an exported website lists a wrapped section's revealing elements through the group", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const heading = createText({ id: 'heading', role: 'heading' })
    const body = createText({ id: 'body' })
    const wrapper = createGroup({ id: 'wrapper', children: [heading, body] })
    const section = createGroup({ id: 'section', role: 'section', children: [wrapper] })
    doc.pages[0]!.elements = [section]
    doc.pages[0]!.stage = { kind: 'road', theme: 'neon', stops: { [section.id]: { reveal: true } } }
    const files = await exportHtmlFiles(doc, 'site')
    const out = await withStage(files, doc, 'site', false, htmlPageFiles(doc, 'site'), script)
    const page = new DOMParser().parseFromString(out.get('index.html') as string, 'text/html')
    const children = page.querySelectorAll(
      '[data-el-id="section"] [data-el-id="wrapper"] [data-el-id]',
    )
    expect(Array.from(children, (el) => el.getAttribute('data-el-id'))).toEqual([
      heading.id,
      body.id,
    ])
    expect(readStageData(page)?.reveal).toEqual({ 0: [body.id] })
  })

  it("a website page's own fill is painted under its stage, never over it", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const sections = [0, 1].map((i) => ({ ...createShape(), role: 'section' as const, y: i * 900 }))
    doc.pages = [{ ...createPage('#e6edf0'), elements: sections, height: 1800 }]
    doc.pages[0]!.stage = { kind: 'road', theme: 'neon' }
    const files = new Map<string, string | Uint8Array>([
      [
        'index.html',
        '<!doctype html><html><head></head><body><div class="artboard-frame"><div class="al-page" data-artboard-page style="background:#e6edf0"></div></div></body></html>',
      ],
    ])
    const out = await withStage(files, doc, 'site', false, ['index.html'], script)
    document.documentElement.innerHTML = (out.get('index.html') as string).replace(
      /^<!doctype html>/i,
      '',
    )
    // page fill, then the stage, then the content: the backdrop carries the fill, the page
    // box over the stage is see-through
    const backdrop = document.querySelector<HTMLElement>('.gladoffice-stage-backdrop')!
    expect(getComputedStyle(backdrop).backgroundColor).toBe('rgb(230, 237, 240)')
    const pageBox = document.querySelector<HTMLElement>('[data-artboard-page]')!
    expect(getComputedStyle(pageBox).backgroundColor).toBe('rgba(0, 0, 0, 0)')
    document.documentElement.innerHTML = '<head></head><body></body>'
  })

  it("a single file of a multi-page website gets each page's stage and each kind's runtime once", async () => {
    const doc = { ...createDocument({ width: 1440, height: 900 }), kind: 'site' as const }
    const page = (kind: 'road' | 'strip') => {
      const sections = [0, 1].map((i) => ({
        ...createShape(),
        role: 'section' as const,
        y: i * 900,
      }))
      return { ...createPage(), elements: sections, height: 1800, stage: { kind, theme: 'neon' } }
    }
    doc.pages = [page('road'), page('strip'), { ...page('road'), stage: undefined }]
    const html =
      '<!doctype html><html><head></head><body>' +
      [1, 2, 3]
        .map((n) => `<section id="html-page-${n}" data-html-page><main></main></section>`)
        .join('') +
      '</body></html>'
    const out = await withStage(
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
    // each page with a stage: its backdrop first in its own root, and its data beside it
    expect(roots.map((r) => !!r.querySelector(':scope > .gladoffice-stage-backdrop'))).toEqual([
      true,
      true,
      false,
    ])
    const blocks = readStageBlocks(single)
    expect(blocks.map((b) => [b.root, b.data.stage.kind])).toEqual([
      [roots[0], 'road'],
      [roots[1], 'strip'],
    ])
    expect(blocks[0]!.data.stops.map((s) => s.id)).toEqual(doc.pages[0]!.elements.map((e) => e.id))
    // each kind's runtime inlined once, the stage's CSS once
    const runtimes = [...single.querySelectorAll('script[type="module"]')].map((s) => s.textContent)
    expect(runtimes).toEqual(['/* stage-road */', '/* stage-strip */'])
    expect(single.querySelectorAll('style')).toHaveLength(1)
  })
})
