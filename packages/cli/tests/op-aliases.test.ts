// SPDX-License-Identifier: Apache-2.0
// The first op and field aliases through the CLI (docs/spec/agent-editors.md, Op aliases and
// unknown fields); the per-domain casing and unknown-field cases are in batch-domains.test.ts.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { loadCatalog } from '../src/commands/guide-run'
import { signatureFromSchema } from '../src/op-catalog'
import { run, tempDir, writeMinimalPdf } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })

function opsFile(dir: string, ops: unknown[]): string {
  const path = join(dir, `ops-${Math.random().toString(36).slice(2)}.json`)
  writeFileSync(path, JSON.stringify(ops))
  return path
}

async function made(argv: string[], dir: string, out: string): Promise<string> {
  const r = await cli([...argv, '--out', out], dir)
  expect(r.code, r.stdout).toBe(0)
  return join(dir, out)
}

describe('docs aliases', () => {
  it('docs content ops are camelCase and the tool names stay accepted', async () => {
    const catalog = await loadCatalog('docs')
    const content = catalog.groups.find((g) => g.name === 'content')!.ops
    expect(content).toContain('insertContent')
    expect(content).toContain('defineStyle')
    expect(content.filter((op) => op.includes('_'))).toEqual([])
    const dir = tempDir()
    writeFileSync(join(dir, 'a.md'), '# Title\n\nBody text\n')
    const file = await made(['create', '--type', 'docx', '--from', 'a.md'], dir, 'a.docx')
    const r = await cli(
      [
        'docs',
        'apply',
        file,
        '--ops',
        opsFile(dir, [
          { op: 'insertContent', html: '<p>camel</p>' },
          { op: 'insert_content', html: '<p>snake</p>' },
          {
            op: 'define_style',
            styleId: 'Quote2',
            name: 'Quote 2',
            type: 'paragraph',
            paragraph: { indentFirstLine: '1cm' },
          },
        ]),
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const detail = r.json().detail
    expect(detail.results.map((x: { op: string }) => x.op)).toEqual([
      'insertContent',
      'insertContent',
      'defineStyle',
    ])
    expect(detail.aliased).toEqual([
      { index: 1, sent: 'insert_content', op: 'insertContent' },
      { index: 2, sent: 'define_style', op: 'defineStyle' },
    ])
    const text = JSON.stringify((await cli(['docs', 'read', file, '--full'], dir)).json())
    expect(text).toContain('camel')
    expect(text).toContain('snake')
  })

  it("docs nodeType heading, paragraph and listItem target the editor's blocks", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'a.md'), '# Heading text\n\nplain words\n')
    const file = await made(['create', '--type', 'docx', '--from', 'a.md'], dir, 'a.docx')
    const r = await cli(
      [
        'docs',
        'apply',
        file,
        '--ops',
        opsFile(dir, [
          { op: 'findReplace', target: { nodeType: 'heading' }, find: 'text', replace: 'H' },
          { op: 'findReplace', target: { nodeType: 'paragraph' }, find: 'words', replace: 'P' },
          { op: 'setParagraphFormat', target: { nodeType: 'paragraph' }, firstLineIndent: 240 },
        ]),
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const text = JSON.stringify((await cli(['docs', 'read', file, '--full'], dir)).json())
    expect(text).toContain('Heading H')
    expect(text).toContain('plain P')
  })
})

describe('slides and design', () => {
  it("slides and design accept each other's delete and remove words", async () => {
    const dir = tempDir()
    const deck = join(dir, 'deck.pptx')
    const two = [
      { op: 'addBlankSlide', target: { slide: 0 } },
      {
        op: 'addElement',
        target: { slide: 0 },
        kind: 'textbox',
        offset: { x: 0, y: 0, cx: 914400, cy: 914400 },
        paragraphs: [{ runs: [{ text: 'x' }] }],
      },
    ]
    expect(
      (await cli(['create', '--type', 'pptx', '--ops', opsFile(dir, two), '--out', deck], dir))
        .code,
    ).toBe(0)
    const slides = await cli(
      [
        'slides',
        'apply',
        deck,
        '--ops',
        opsFile(dir, [{ op: 'removeSlide', target: { slide: 1 } }]),
      ],
      dir,
    )
    expect(slides.code, slides.stdout).toBe(0)
    expect(slides.json().detail.aliased).toEqual([
      { index: 0, sent: 'removeSlide', op: 'deleteSlide' },
    ])
    expect((await cli(['slides', 'read', deck], dir)).json().detail.slides).toBe(1)

    const design = await made(['design', 'create', '--blank', '400x300'], dir, 'd.glad')
    const add = await cli(
      [
        'design',
        'apply',
        design,
        '--ops',
        opsFile(dir, [
          { op: 'addPage' },
          { op: 'addElement', page: 0, element: { type: 'text', id: 't', text: 'gone' } },
        ]),
      ],
      dir,
    )
    expect(add.code, add.stdout).toBe(0)
    const removed = await cli(
      [
        'design',
        'apply',
        design,
        '--ops',
        opsFile(dir, [
          { op: 'deleteElement', id: 't' },
          { op: 'deleteSlide', page: 1 },
        ]),
      ],
      dir,
    )
    expect(removed.code, removed.stdout).toBe(0)
    expect(removed.json().detail.records.map((x: { op: string }) => x.op)).toEqual([
      'removeElement',
      'removePage',
    ])
  })

  it("slides and design accept each other's transition, chart and video field names", async () => {
    const dir = tempDir()
    const deck = join(dir, 'deck.pptx')
    const box = { x: 0, y: 0, cx: 914400, cy: 914400 }
    const slidesOps = [
      { op: 'addBlankSlide', target: { slide: 0 } },
      { op: 'setTransition', target: { slide: 0 }, effect: 'fade', duration: 1000 },
      { op: 'addBlankSlide', target: { slide: 1 } },
      { op: 'setTransition', target: { slide: 1 }, kind: 'morph', duration: 300 },
      {
        op: 'addChart',
        target: { slide: 0 },
        type: 'column',
        categories: ['A', 'B'],
        series: [{ name: 's', values: [1, 2] }],
        offset: box,
      },
    ]
    const created = await cli(
      ['create', '--type', 'pptx', '--ops', opsFile(dir, slidesOps), '--out', deck],
      dir,
    )
    expect(created.code, created.stdout).toBe(0)
    const page = (await cli(['slides', 'read', deck, '--full'], dir)).json().detail.pages[0]
    expect(page.transition).toBe('fade')
    expect(page.elements.find((e: { type: string }) => e.type === 'chart').chart.barDir).toBe('col')
    const zip = await JSZip.loadAsync(readFileSync(deck))
    expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toMatch(
      /<p:transition\b[^>]*\bspd="slow"/,
    )
    // a morph's own speed and length give way to the duration asked for
    const morph = await zip.file('ppt/slides/slide2.xml')!.async('string')
    expect(morph).toMatch(/<p:transition\b[^>]*\bspd="fast"[^>]*\bp14:dur="300"/)
    expect(morph).not.toMatch(/spd="slow"/)

    const design = await made(['design', 'create', '--blank', '400x300'], dir, 'd.glad')
    const picture = join(import.meta.dirname, '../../../e2e/fixtures/conversion-matrix/pic.png')
    const r = await cli(
      [
        'design',
        'apply',
        design,
        '--ops',
        opsFile(dir, [
          { op: 'setTransition', page: 0, kind: 'fade' },
          {
            op: 'addChart',
            page: 0,
            kind: 'bar',
            categories: ['A', 'B'],
            series: [{ name: 's', values: [1, 2] }],
          },
          { op: 'addElement', page: 0, element: { type: 'image', id: 'p', bytes: picture } },
        ]),
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const read = (await cli(['design', 'read', design], dir)).json().detail.pages[0]
    expect(read.transition.effect).toBe('fade')
    expect(read.elements.find((e: { type: string }) => e.type === 'chart').chart.type).toBe('bar')
    expect(read.elements.find((e: { id: string }) => e.id === 'p').type).toBe('image')
  })
})

describe('pdf', () => {
  it('a pdf op name without its prefix is the pdf_ op', async () => {
    const dir = tempDir()
    const file = writeMinimalPdf(join(dir, 'two.pdf'), ['p1', 'p2'])
    const r = await cli(
      [
        'pdf',
        'apply',
        file,
        '--ops',
        opsFile(dir, [{ op: 'pagesRotate', pages: [1], quarterTurns: 1 }]),
      ],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.aliased).toEqual([
      { index: 0, sent: 'pagesRotate', op: 'pdf_pages_rotate' },
    ])
  })
})

describe('units', () => {
  it('a unit is never read from a word in a description', () => {
    const steps = {
      type: 'number',
      minimum: -28,
      maximum: 28,
      description: 'semitones up or down, in key',
    }
    expect(signatureFromSchema({ properties: { steps } })).toBe('{steps?: n(-28..28 semitones)}')
    const turn = { type: 'number', minimum: -360, maximum: 360, description: 'turn in place' }
    expect(signatureFromSchema({ properties: { turn } })).toBe('{turn?: n(-360..360)}')
    const width = { type: 'number', description: 'width, in' }
    expect(signatureFromSchema({ properties: { width } })).toBe('{width?: n}')
    // a unit right after a number still reads: "0.5in"
    const margin = { type: 'number', description: '0.5in by default' }
    expect(signatureFromSchema({ properties: { margin } })).toBe('{margin?: n(in)}')
    const style = {
      type: 'integer',
      minimum: 0,
      maximum: 11,
      description: "WordArt styles gallery, 0-11 in PowerPoint's order",
    }
    expect(signatureFromSchema({ properties: { style } })).toBe('{style?: n(0..11)}')
  })
})
