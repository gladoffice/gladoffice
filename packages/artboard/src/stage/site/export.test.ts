// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The stage in the HTML export (docs/spec/slides-stage.md, 5), with the placeholder kind.
import { describe, expect, it, vi } from 'vitest'
import { createDocument, createPage, createShape, createText } from '../../utils/factory'
import type { ArtboardDocument } from '../../types'
import { exportHtmlFiles, htmlPageFiles } from '../../export/html/bundle'
import { withStage } from './export'
import { readStageData, type StageData } from './runtime'

// the kinds' own stills need a canvas (the road) or are SVG kept inline (the strip)
vi.mock('../load', async () => {
  const { placeholderKind } = await import('../placeholder')
  return { loadStageKind: async () => placeholderKind }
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
})
