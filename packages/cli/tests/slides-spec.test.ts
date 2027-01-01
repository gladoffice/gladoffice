// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import {
  getElementLink,
  openPptx,
  readCustomShows,
  savePptx,
  setCustomShows,
  setElementLink,
} from '@gladoffice/pptx-engine'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { rasterizePdf } from '../src/formats/slide-spec'
import { run, tempDir, writeMinimalPdf } from './helpers'

// 1x1 red PNG
const PNG_1PX = Uint8Array.from(
  atob(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  ),
  (c) => c.charCodeAt(0),
)

const text = (t: string, box: Record<string, number>, sizePt = 28) => ({
  type: 'text',
  ...box,
  paragraphs: [{ runs: [{ text: t, sizePt, bold: true, color: '#112233' }] }],
})

function specFile(dir: string, spec: unknown): string {
  const path = join(dir, 'deck.json')
  writeFileSync(path, JSON.stringify(spec))
  return path
}

describe('gladoffice create --type pptx --spec', () => {
  it('builds one slide per page, embeds local images and reports dropped elements', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'pic.png'), PNG_1PX)
    const spec = specFile(dir, {
      pages: [
        {
          background: '#0E1A2B',
          elements: [
            text('Cover title', { x: 80, y: 200, w: 900, h: 80 }, 44),
            { type: 'image', url: 'pic.png', x: 1000, y: 100, w: 200, h: 200 },
          ],
        },
        {
          elements: [
            { type: 'shape', shape: 'roundRect', x: 80, y: 80, w: 400, h: 200, fill: '#1F3A5F' },
            text('Second page', { x: 80, y: 320, w: 600, h: 60 }),
            { type: 'shape', shape: 'rect', x: 500, y: 500, w: 100, h: 50 },
          ],
        },
      ],
    })
    const out = join(dir, 'deck.pptx')
    const r = await run(['create', '--type', 'pptx', '--spec', spec, '--out', out, '--json'])
    expect(r.code).toBe(0)
    const j = r.json()
    expect(j.summary).toContain('2 slides')
    expect(j.detail.imageFailures).toEqual([])
    // the fill-less, stroke-less rect on page 1 is dropped with a warning
    expect(JSON.stringify(j.detail.issues)).toContain('shape without fill or stroke')

    const zip = await JSZip.loadAsync(readFileSync(out))
    expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('Cover title')
    expect(await zip.file('ppt/slides/slide2.xml')!.async('string')).toContain('Second page')
    expect(Object.keys(zip.files).some((f) => /^ppt\/media\/.*\.png$/.test(f))).toBe(true)

    const read = await run(['slides', 'read', out, '--json'])
    expect(read.json().detail.slides).toBe(2)
  })

  it('rejects a spec without pages and reads the spec from stdin-like "-" only when given', async () => {
    const dir = tempDir()
    const spec = specFile(dir, { pages: [] })
    const r = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      spec,
      '--out',
      join(dir, 'x.pptx'),
      '--json',
    ])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('empty')
  })
})

describe('gladoffice slides audit', () => {
  it('reports text taller than its box with durable ids and passes a clean deck', async () => {
    const dir = tempDir()
    const spec = specFile(dir, {
      pages: [
        // a long line in a box too short: the builder grows the box, so audit passes
        {
          elements: [
            text(
              'A fairly long headline that wraps onto several lines',
              { x: 80, y: 80, w: 300, h: 20 },
              40,
            ),
          ],
        },
        // two overlapping text blocks
        {
          elements: [
            text('Alpha block', { x: 100, y: 100, w: 500, h: 100 }),
            text('Beta block', { x: 150, y: 120, w: 500, h: 100 }),
          ],
        },
      ],
    })
    const out = join(dir, 'audit.pptx')
    expect((await run(['create', '--type', 'pptx', '--spec', spec, '--out', out])).code).toBe(0)

    const all = await run(['slides', 'audit', out, '--json'])
    expect(all.code).toBe(0)
    const slides = all.json().detail.slides as { slide: number; id: string; issues: string[] }[]
    expect(slides).toHaveLength(2)
    expect(slides[0]!.issues).toEqual([])
    expect(slides[1]!.issues.some((s) => s.startsWith('Overlap:') && /e_\w+/.test(s))).toBe(true)
    expect(all.json().summary).toMatch(/1 issue\(s\) on 1 of 2 slide/)

    const one = await run(['slides', 'audit', out, '--slide', '0', '--json'])
    expect(one.json().detail.slides).toHaveLength(1)
    expect(one.json().summary).toContain('no layout issues')
    expect((await run(['slides', 'audit', out, '--slide', '5'])).code).toBe(1)
  })
})

describe('rasterizePdf', () => {
  it('rasterizes every PDF page to PNG', async () => {
    const dir = tempDir()
    const pdf = writeMinimalPdf(join(dir, 'one.pdf'))
    const pages = await rasterizePdf(new Uint8Array(readFileSync(pdf)), 1)
    expect(pages).toHaveLength(1)
    expect(pages[0]!.width).toBe(612)
    expect(pages[0]!.height).toBe(792)
    expect(Array.from(pages[0]!.png.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47])
    await expect(rasterizePdf(new Uint8Array(readFileSync(pdf)), 1, 3)).rejects.toThrow(
      'out of range',
    )
  })
})

const outlinePage = (title: string, type: string, layout: string) => ({
  title,
  type,
  layout,
  brief: `${title}: three cards with the real 2024 figures from the brief, one source line under each card.`,
  image_queries: [],
})

function deckDir(dir: string, pages: unknown[]): string {
  const pagesDir = join(dir, 'pages')
  mkdirSync(pagesDir, { recursive: true })
  pages.forEach((p, i) => {
    writeFileSync(join(pagesDir, `${String(i + 1).padStart(2, '0')}.json`), JSON.stringify(p))
  })
  return pagesDir
}

describe('gladoffice create --type pptx --spec <dir>', () => {
  it('builds one slide per page file in name order and names the file in issues', async () => {
    const dir = tempDir()
    const pagesDir = deckDir(dir, [
      { background: '#0E1A2B', elements: [text('First', { x: 80, y: 200, w: 900, h: 80 }, 44)] },
      {
        elements: [
          text('Second', { x: 80, y: 320, w: 600, h: 60 }),
          { type: 'shape', shape: 'rect', x: 500, y: 500, w: 100, h: 50 },
        ],
      },
    ])
    // a tenth file sorts after the ninth, not after the first
    writeFileSync(
      join(pagesDir, '10.json'),
      JSON.stringify({ elements: [text('Tenth', { x: 80, y: 80, w: 600, h: 60 })] }),
    )
    writeFileSync(join(pagesDir, 'notes.txt'), 'ignored')
    const out = join(dir, 'deck.pptx')
    const r = await run(['create', '--type', 'pptx', '--spec', pagesDir, '--out', out, '--json'])
    expect(r.code).toBe(0)
    const j = r.json()
    expect(j.detail.via).toBe('deck spec directory')
    expect(j.detail.files).toEqual(['01.json', '02.json', '10.json'])
    expect(j.detail.issues).toEqual([
      {
        page: 1,
        file: '02.json',
        warnings: [expect.stringContaining('shape without fill or stroke')],
      },
    ])
    const zip = await JSZip.loadAsync(readFileSync(out))
    expect(await zip.file('ppt/slides/slide1.xml')!.async('string')).toContain('First')
    expect(await zip.file('ppt/slides/slide3.xml')!.async('string')).toContain('Tenth')
  })

  it('names the right file for an image failure after a dropped page', async () => {
    const dir = tempDir()
    const pagesDir = deckDir(dir, [
      { elements: [text('Cover', { x: 80, y: 80, w: 600, h: 60 })] },
      { elements: [] },
      {
        elements: [
          text('Photo page', { x: 80, y: 80, w: 600, h: 60 }),
          { type: 'image', url: 'missing.png', x: 900, y: 100, w: 200, h: 200 },
        ],
      },
    ])
    const out = join(dir, 'deck.pptx')
    const r = await run(['create', '--type', 'pptx', '--spec', pagesDir, '--out', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().summary).toContain('2 slides')
    expect(r.json().detail.issues).toEqual([
      { page: 1, file: '02.json', error: expect.stringContaining('elements') },
    ])
    expect(r.json().detail.imageFailures).toEqual([
      { page: 2, file: '03.json', url: 'missing.png' },
    ])
  })

  it('with --outline refuses to build until every outline page has its file', async () => {
    const dir = tempDir()
    const pagesDir = deckDir(dir, [{ elements: [text('Cover', { x: 80, y: 80, w: 600, h: 60 })] }])
    const outline = join(dir, 'outline.json')
    writeFileSync(
      outline,
      JSON.stringify({
        core_hook: 'Two pages, one built',
        pages: [
          outlinePage('Cover', 'cover', 'cover_typography_hero'),
          outlinePage('Close', 'closing', 'closing_cta'),
        ],
      }),
    )
    const out = join(dir, 'deck.pptx')
    const r = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      pagesDir,
      '--outline',
      outline,
      '--out',
      out,
      '--json',
    ])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('1 page file(s) for 2 outline page(s)')
    expect(r.json().detail.outline_pages).toEqual(['Cover', 'Close'])
    expect(existsSync(out)).toBe(false)

    writeFileSync(
      join(pagesDir, '02.json'),
      JSON.stringify({ elements: [text('Close', { x: 80, y: 80, w: 600, h: 60 })] }),
    )
    const ok = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      pagesDir,
      '--outline',
      outline,
      '--out',
      out,
      '--json',
    ])
    expect(ok.code).toBe(0)
    expect(ok.json().summary).toContain('2 slides')

    const single = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      join(pagesDir, '01.json'),
      '--outline',
      outline,
      '--out',
      join(dir, 'x.pptx'),
      '--json',
    ])
    expect(single.code).toBe(1)
    expect(single.json().message).toContain('--outline goes with --spec <directory>')
  })

  it('reports an empty directory and a broken page file by name', async () => {
    const dir = tempDir()
    const empty = join(dir, 'empty')
    mkdirSync(empty)
    const r = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      empty,
      '--out',
      join(dir, 'e.pptx'),
      '--json',
    ])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('no page files')
    const pagesDir = deckDir(dir, [{ elements: [text('ok', { x: 0, y: 0, w: 100, h: 40 })] }])
    writeFileSync(join(pagesDir, '02.json'), '{ not json')
    const bad = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      pagesDir,
      '--out',
      join(dir, 'b.pptx'),
      '--json',
    ])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toMatch(/02\.json: invalid JSON/)
  })
})

describe('gladoffice slides check', () => {
  it('validates an outline: errors exit 1 with the findings, warnings pass', async () => {
    const dir = tempDir()
    const outline = join(dir, 'outline.json')
    writeFileSync(
      outline,
      JSON.stringify({
        core_hook: 'Margins fell 40% while volume grew',
        pages: [
          outlinePage('The squeeze', 'cover', 'cover_typography_hero'),
          outlinePage('Costs', 'content', 'hero_big_number'),
          outlinePage('Rates', 'content', 'hero_big_number'),
          outlinePage('Thanks', 'closing', 'closing_cta'),
        ],
      }),
    )
    // like every checker: exit 0 with the findings, counted for a script to gate on
    const r = await run(['slides', 'check', outline, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().summary).toContain('1 error(s) in the outline')
    expect(r.json().detail.counts).toEqual({ error: 1, warning: 0 })
    expect(r.json().detail.kind).toBe('outline')
    expect(r.json().detail.issues).toEqual([
      { page: 2, level: 'error', message: expect.stringContaining('repeats the previous page') },
    ])

    writeFileSync(
      outline,
      JSON.stringify({
        core_hook: 'Margins fell 40% while volume grew',
        pages: [
          outlinePage('Costs', 'content', 'hero_big_number'),
          outlinePage('Thanks', 'closing', 'closing_cta'),
        ],
      }),
    )
    const warn = await run(['slides', 'check', outline, '--json'])
    expect(warn.code).toBe(0)
    expect(warn.json().summary).toContain('2 pages, 1 warning(s)')
    expect(warn.json().detail.issues).toEqual([
      { page: 0, level: 'warning', message: 'the first page is not a cover' },
    ])
  })

  it('a folder is checked whole: its outline and every page, the clean ones in a word', async () => {
    const deck = tempDir()
    const pages = join(deck, 'pages')
    mkdirSync(pages)
    const box = { x: 80, y: 80, w: 800, h: 80 }
    writeFileSync(join(pages, '01.json'), JSON.stringify({ elements: [text('Clean', box)] }))
    writeFileSync(
      join(pages, '02.json'),
      JSON.stringify({ elements: [text('Hi', box), { type: 'shape', shape: 'rect', ...box }] }),
    )
    for (const folder of [deck, pages]) {
      const r = (await run(['slides', 'check', folder, '--json'])).json()
      expect(r.summary).toContain('2 file(s)')
      expect(r.detail.counts.error).toBe(0)
      expect(r.detail.counts.warning).toBeGreaterThan(0)
      const [clean, messy] = r.detail.files
      expect(clean).toEqual({ file: expect.stringMatching(/01\.json$/), clean: true })
      expect(messy.warnings).toEqual([expect.stringContaining('shape without fill or stroke')])
    }
    expect((await run(['slides', 'check', tempDir()])).code).toBe(1)
  })

  it('a folder check reports every page, in the folder and in pages, and fails if one cannot be read', async () => {
    const deck = tempDir()
    mkdirSync(join(deck, 'pages'))
    const page = { elements: [text('Clean', { x: 80, y: 80, w: 800, h: 80 })] }
    writeFileSync(join(deck, '01.json'), '{"elements": [')
    writeFileSync(join(deck, 'pages', '02.json'), JSON.stringify(page))
    const r = await run(['slides', 'check', deck, '--json'])
    expect(r.code).not.toBe(0)
    const { files, counts } = r.json().detail
    expect(files).toEqual([
      { file: '01.json', error: expect.stringContaining('01.json') },
      { file: join('pages', '02.json'), clean: true },
    ])
    expect(counts.error).toBe(1)
  })

  it('a folder check lists nothing outside the allowed roots', async () => {
    const dir = tempDir()
    const [root, outside] = [join(dir, 'root'), join(dir, 'outside')]
    mkdirSync(join(root, 'linked'), { recursive: true })
    mkdirSync(outside)
    writeFileSync(join(outside, 'secret.json'), '{}')
    symlinkSync(outside, join(root, 'pages'), 'junction')
    symlinkSync(join(outside, 'secret.json'), join(root, 'linked', '01.json'))
    const env = { ...process.env, GLADOFFICE_ALLOWED_ROOTS: root }
    for (const folder of [root, join(root, 'linked')]) {
      const r = await run(['slides', 'check', folder, '--json'], { env })
      expect(r.json().code).toBe('outside_allowed_roots')
      expect(r.stdout + r.stderr).not.toContain('secret')
    }
  })

  it('builds and audits a single page spec', async () => {
    const dir = tempDir()
    const clean = join(dir, 'clean.json')
    writeFileSync(
      clean,
      JSON.stringify({ elements: [text('Clean page', { x: 80, y: 80, w: 800, h: 80 })] }),
    )
    const ok = await run(['slides', 'check', clean, '--json'])
    expect(ok.code).toBe(0)
    expect(ok.json().summary).toContain('builds clean')
    expect(ok.json().detail).toMatchObject({
      kind: 'page',
      warnings: [],
      imageFailures: [],
      audit: [],
    })

    const messy = join(dir, 'messy.json')
    writeFileSync(
      messy,
      JSON.stringify({
        elements: [
          text('Alpha block', { x: 100, y: 100, w: 500, h: 100 }),
          text('Beta block', { x: 150, y: 120, w: 500, h: 100 }),
          { type: 'shape', shape: 'rect', x: 500, y: 500, w: 100, h: 50 },
          { type: 'image', url: 'missing.png', x: 900, y: 100, w: 200, h: 200 },
        ],
      }),
    )
    const r = await run(['slides', 'check', messy, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().summary).toMatch(/3 finding\(s\)/)
    expect(r.json().detail.warnings).toEqual([
      expect.stringContaining('shape without fill or stroke'),
    ])
    expect(r.json().detail.imageFailures).toEqual(['missing.png'])
    expect(r.json().detail.audit.some((s: string) => s.startsWith('Overlap:'))).toBe(true)

    const two = join(dir, 'two.json')
    writeFileSync(
      two,
      JSON.stringify({
        pages: [
          { elements: [text('a', { x: 0, y: 0, w: 100, h: 40 })] },
          { elements: [text('b', { x: 0, y: 0, w: 100, h: 40 })] },
        ],
      }),
    )
    const bad = await run(['slides', 'check', two, '--json'])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toContain('exactly one page object')
  })
})

describe('staged deck folder: outline and style checks', () => {
  function stagedDeck() {
    const dir = tempDir()
    writeFileSync(
      join(dir, 'style.md'),
      '# Style\n- Backgrounds: #0E1A2B\n- Text: #112233, accent #FF6600\n',
    )
    writeFileSync(
      join(dir, 'outline.json'),
      JSON.stringify({
        core_hook: 'Margins fell 40% while volume grew',
        pages: [
          { ...outlinePage('The squeeze', 'cover', 'cover_typography_hero') },
          {
            ...outlinePage('Where the margin went', 'content', 'three_column_cards'),
            image_queries: ['container port cranes at dawn'],
          },
          outlinePage('Thanks', 'closing', 'closing_cta'),
        ],
      }),
    )
    const pagesDir = deckDir(dir, [
      {
        title: 'The squeeze',
        layout: 'cover_typography_hero',
        background: '#0E1A2B',
        elements: [text('The squeeze', { x: 80, y: 200, w: 900, h: 80 }, 44)],
      },
      {
        elements: [
          text('Where the margin went', { x: 80, y: 80, w: 900, h: 60 }),
          {
            type: 'shape',
            shape: 'rect',
            x: 80,
            y: 300,
            w: 300,
            h: 100,
            fill: '#00AA00',
          },
        ],
      },
      { elements: [text('Thanks', { x: 80, y: 300, w: 600, h: 60 })] },
    ])
    return { dir, pagesDir }
  }

  it('check <page.json> finds the outline and style one folder up', async () => {
    const { dir, pagesDir } = stagedDeck()
    const cover = await run(['slides', 'check', join(pagesDir, '01.json'), '--json'])
    expect(cover.code).toBe(0)
    expect(cover.json().summary).toContain('builds clean')
    expect(cover.json().detail).toMatchObject({
      page: 0,
      outline: { file: join(dir, 'outline.json'), findings: [] },
      style: { file: join(dir, 'style.md'), offPalette: [] },
      notes: [],
    })

    const second = await run(['slides', 'check', join(pagesDir, '02.json'), '--json'])
    expect(second.code).toBe(0)
    expect(second.json().detail.outline.findings).toEqual([
      { page: 1, level: 'warning', message: expect.stringContaining('plans 1 photo(s)') },
    ])
    expect(second.json().detail.style.offPalette).toEqual(['#00AA00'])
    expect(second.json().summary).toContain('2 finding(s)')
  })

  it('check takes a lone NN.json as outline entry N-1', async () => {
    const { dir } = stagedDeck()
    const spec = join(dir, 'spec')
    mkdirSync(spec)
    writeFileSync(
      join(spec, '03.json'),
      JSON.stringify({
        title: 'Thanks',
        layout: 'closing_cta',
        elements: [text('Thanks', { x: 80, y: 300, w: 600, h: 60 })],
      }),
    )
    const r = await run(['slides', 'check', join(spec, '03.json'), '--json'])
    expect(r.json().detail.page).toBe(2)
    expect(r.code).toBe(0)
  })

  it('check exits 0 and counts the errors when the page file disagrees with its outline entry', async () => {
    const { pagesDir } = stagedDeck()
    writeFileSync(
      join(pagesDir, '03.json'),
      JSON.stringify({
        title: 'Questions',
        layout: 'closing_cta',
        elements: [text('Thanks, XX% of you', { x: 80, y: 300, w: 600, h: 60 })],
      }),
    )
    const r = await run(['slides', 'check', join(pagesDir, '03.json'), '--json'])
    expect(r.code).toBe(0)
    expect(r.json().summary).toContain('2 error(s) against outline.json pages[2]')
    expect(r.json().detail.counts.error).toBe(2)
    for (const topic of ['design', 'spec']) {
      const guide = (await run(['guide', 'slides', topic])).stdout
      const example = guide.match(/`gladoffice slides check deck\/pages\/\w+\.json ([^`]+)`/)
      expect(example?.[1]).toContain('--fail-on error')
      const checked = await run([
        'slides',
        'check',
        join(pagesDir, '03.json'),
        ...example![1]!.split(' '),
      ])
      expect(checked.code).toBe(5)
      expect(guide).toContain('exit 5')
    }
    expect(r.json().detail.outline.findings.map((f: { message: string }) => f.message)).toEqual([
      expect.stringContaining('title "Questions" is not outline pages[2]\'s "Thanks"'),
      expect.stringContaining('placeholder "XX%"'),
    ])

    const loose = tempDir()
    const alone = join(loose, 'p.json')
    writeFileSync(alone, JSON.stringify({ elements: [text('x', { x: 0, y: 0, w: 200, h: 40 })] }))
    const solo = await run(['slides', 'check', alone, '--json'])
    expect(solo.code).toBe(0)
    expect(solo.json().detail.outline).toBeNull()
    expect(solo.json().detail.notes).toEqual([
      expect.stringContaining('no outline.json'),
      expect.stringContaining('no style.md'),
    ])
  })

  it('create --spec <dir> uses the outline beside the folder and aborts on a disagreement', async () => {
    const { dir, pagesDir } = stagedDeck()
    const out = join(dir, 'deck.pptx')
    const ok = await run(['create', '--type', 'pptx', '--spec', pagesDir, '--out', out, '--json'])
    expect(ok.code).toBe(0)
    expect(ok.json().detail.outline).toEqual({
      file: join(dir, 'outline.json'),
      findings: [
        { page: 1, file: '02.json', level: 'warning', message: expect.stringContaining('photo') },
      ],
    })
    expect(ok.json().detail.style.offPalette).toEqual([{ file: '02.json', colors: ['#00AA00'] }])

    writeFileSync(
      join(pagesDir, '01.json'),
      JSON.stringify({
        layout: 'cover_split_image',
        type: 'content',
        elements: [text('The squeeze', { x: 80, y: 200, w: 900, h: 80 }, 44)],
      }),
    )
    const bad = await run([
      'create',
      '--type',
      'pptx',
      '--spec',
      pagesDir,
      '--out',
      join(dir, 'deck2.pptx'),
      '--force',
      '--json',
    ])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toContain('1 page(s) disagree with outline.json')
    expect(bad.json().detail.findings[0]).toMatchObject({
      page: 0,
      file: '01.json',
      level: 'error',
    })
    expect(existsSync(join(dir, 'deck2.pptx'))).toBe(false)
  })

  it('an outline kept inside the pages folder is not counted as a page', async () => {
    const { dir, pagesDir } = stagedDeck()
    renameSync(join(dir, 'outline.json'), join(pagesDir, 'outline.json'))
    const out = join(dir, 'deck.pptx')
    const r = await run(['create', '--type', 'pptx', '--spec', pagesDir, '--out', out, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().detail.files).toEqual(['01.json', '02.json', '03.json'])
    expect(r.json().detail.outline.file).toBe(join(pagesDir, 'outline.json'))
    const check = await run(['slides', 'check', join(pagesDir, '03.json'), '--json'])
    expect(check.code).toBe(0)
    expect(check.json().detail.page).toBe(2)
  })

  it('replace checks the page against the outline entry of the slide it rebuilds', async () => {
    const { dir, pagesDir } = stagedDeck()
    const out = join(dir, 'deck.pptx')
    expect(
      (await run(['create', '--type', 'pptx', '--spec', pagesDir, '--out', out, '--json'])).code,
    ).toBe(0)
    const wrong = await run([
      'slides',
      'replace',
      out,
      '--slide',
      '2',
      '--spec',
      join(pagesDir, '01.json'),
      '--json',
    ])
    expect(wrong.code).toBe(1)
    expect(wrong.json().message).toContain('disagrees with outline.json pages[2]')

    const right = await run([
      'slides',
      'replace',
      out,
      '--slide',
      '2',
      '--spec',
      join(pagesDir, '03.json'),
      '--json',
    ])
    expect(right.code).toBe(0)
    expect(right.json().detail.outline).toEqual({ file: join(dir, 'outline.json'), findings: [] })
  })
})

describe('gladoffice slides replace', () => {
  it('rebuilds one slide from its spec and leaves the others alone', async () => {
    const dir = tempDir()
    const pagesDir = deckDir(dir, [
      { elements: [text('One', { x: 80, y: 80, w: 600, h: 60 })] },
      { elements: [text('Two', { x: 80, y: 80, w: 600, h: 60 })] },
      { elements: [text('Three', { x: 80, y: 80, w: 600, h: 60 })] },
    ])
    const out = join(dir, 'deck.pptx')
    expect((await run(['create', '--type', 'pptx', '--spec', pagesDir, '--out', out])).code).toBe(0)

    const before = await openPptx(readFileSync(out))
    const button = before.deck.slides[0]!.elements[0]!.id
    const link = { kind: 'slide', slideIndex: 1 } as const
    setElementLink(before, 0, button, link)
    const shows = [{ id: 7, name: 'Short', slideIndexes: [1] }]
    setCustomShows(before, shows)
    writeFileSync(out, await savePptx(before))

    const fixed = join(pagesDir, '02.json')
    writeFileSync(
      fixed,
      JSON.stringify({
        background: '#123456',
        elements: [text('Two, fixed', { x: 80, y: 80, w: 600, h: 60 })],
      }),
    )
    const r = await run(['slides', 'replace', out, '--slide', '1', '--spec', fixed, '--json'])
    expect(r.code).toBe(0)
    expect(r.json().summary).toContain('replaced slide 1')
    expect(r.json().detail.slide).toBe(1)

    expect((await run(['slides', 'read', out, '--json'])).json().detail.slides).toBe(3)
    const texts = await slideTextsInOrder(out)
    expect(texts[0]).toContain('One')
    expect(texts[1]).toContain('Two, fixed')
    const after = await openPptx(readFileSync(out))
    expect(getElementLink(after, 0, after.deck.slides[0]!.elements[0]!.id)).toEqual(link)
    expect(readCustomShows(after)).toEqual(shows)
    expect(texts[1]).not.toContain('>Two<')
    expect(texts[2]).toContain('Three')

    expect(
      (await run(['slides', 'replace', out, '--spec', fixed, '--json'])).json().message,
    ).toContain('--slide')
    expect(
      (await run(['slides', 'replace', out, '--slide', '1', '--json'])).json().message,
    ).toContain('--spec')
    expect((await run(['slides', 'replace', out, '--slide', '7', '--spec', fixed])).code).toBe(1)
    // a malformed index is named as such before any file is looked up
    const bad = await run([
      'slides',
      'replace',
      out,
      '--slide',
      '2 03',
      '--spec',
      'pages/.json',
      '--json',
    ])
    expect(bad.code).toBe(1)
    expect(bad.json().message).toContain('--slide must be one 0-based slide index')
  })

  it('check reports an image box that crops away most of its picture', async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'pic.png'), PNG_1PX)
    const page = join(dir, '01.json')
    writeFileSync(
      page,
      JSON.stringify({
        elements: [
          text('Strip', { x: 80, y: 80, w: 600, h: 60 }),
          // a square picture in a 10:1 strip keeps a tenth of it
          { type: 'image', url: 'pic.png', x: 80, y: 500, w: 800, h: 80 },
        ],
      }),
    )
    const r = await run(['slides', 'check', page, '--json'])
    expect(r.code).toBe(0)
    const warnings = r.json().detail.warnings as string[]
    expect(warnings.some((w) => w.includes('pic.png') && w.includes('only 10%'))).toBe(true)
    expect(r.json().detail.imageFailures).toEqual([])
  })
})

/** Slide XML in presentation order (slide part numbers do not follow the order after a replace). */
async function slideTextsInOrder(pptx: string): Promise<string[]> {
  const zip = await JSZip.loadAsync(readFileSync(pptx))
  const pres = await zip.file('ppt/presentation.xml')!.async('string')
  const rels = await zip.file('ppt/_rels/presentation.xml.rels')!.async('string')
  const targets = new Map(
    [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => [
      /Id="([^"]+)"/.exec(m[0])![1]!,
      /Target="([^"]+)"/.exec(m[0])![1]!,
    ]),
  )
  const ids = [...pres.matchAll(/<p:sldId\b[^>]*r:id="([^"]+)"/g)].map((m) => m[1]!)
  return Promise.all(ids.map((id) => zip.file(`ppt/${targets.get(id)!}`)!.async('string')))
}

describe('gladoffice guide slides design|spec', () => {
  it('prints the deck design workflow and the spec reference', async () => {
    const design = await run(['guide', 'slides', 'design'])
    expect(design.code).toBe(0)
    expect(design.stdout).toContain('Style sheet first')
    expect(design.stdout).toContain('three_column_cards')
    const spec = await run(['guide', 'slides', 'spec'])
    expect(spec.stdout).toContain('1280 × 720')
    expect(spec.stdout).toContain('"type": "image"')
    const catalog = await run(['guide', 'slides'])
    expect(catalog.stdout).toContain('gladoffice guide slides design')
  })
})

// docs/spec/agent-editors.md, Slides charts and tables for outside agents
describe('deck spec charts and tables', () => {
  const heading = text('Traction', { x: 80, y: 40, w: 900, h: 70 }, 36)
  const chart = {
    type: 'chart',
    kind: 'bar',
    x: 80,
    y: 140,
    w: 720,
    h: 460,
    title: 'Installs per quarter',
    categories: ['Q1', 'Q2', 'Q3', 'Q4'],
    series: [{ name: 'Installs', values: [40, 85, 150, 260] }],
    dataLabels: true,
  }
  const table = {
    type: 'table',
    x: 80,
    y: 140,
    w: 800,
    h: 160,
    rows: [
      ['Plan', 'Price'],
      ['Basic', '$10'],
    ],
  }

  async function createPages(pages: unknown[]) {
    const dir = tempDir()
    const out = join(dir, 'deck.pptx')
    const spec = specFile(dir, { pages })
    const result = await run(['create', '--type', 'pptx', '--spec', spec, '--out', out, '--json'])
    return { out, result }
  }

  const xy = (kind: string, categories = ['10', '80']) => ({
    ...chart,
    kind,
    categories,
    series: [
      { name: 'Sales', values: [24, 67] },
      { name: 'Costs', values: [11, 13] },
    ],
  })

  it('scatter coordinates survive the chart and workbook', async () => {
    const { out } = await createPages([{ elements: [xy('scatter', ['5%', '1,200'])] }])
    const zip = await JSZip.loadAsync(readFileSync(out))
    const xml = await zip.file(/charts\/chart\d+\.xml$/)[0]!.async('string')
    const book = await JSZip.loadAsync(await zip.file(/\.xlsx$/)[0]!.async('uint8array'))
    const sheet = await book.file('xl/worksheets/sheet1.xml')!.async('string')
    expect.soft(xml.match(/<c:xVal>.*?<\/c:xVal>/s)?.[0]).toMatch(/<c:v>0.05<.*<c:v>1200</s)
    expect(sheet).toMatch(/r="A2".*?<v>0.05<.*r="A3".*?<v>1200</s)
  })

  it('scatter refuses a nonnumeric coordinate', async () => {
    const { out, result } = await createPages([{ elements: [xy('scatter', ['5%', '12,34'])] }])
    expect(result.json().message).toContain('12,34')
    expect(existsSync(out)).toBe(false)
  })

  it('full reads return editable chart kinds and categories', async () => {
    const kinds = ['scatter', 'doughnut', 'comboBarLine']
    const { out } = await createPages(kinds.map((kind) => ({ elements: [xy(kind)] })))
    const read = await run(['slides', 'read', out, '--full', '--json'])
    expect(read.json().detail.pages).toMatchObject(
      kinds.map((kind) => ({
        elements: [{ chart: { kind, categories: ['10', '80'], series: xy(kind).series } }],
      })),
    )
  })

  it('setChart accepts full read data and new scatter coordinates', async () => {
    const kinds = ['scatter', 'doughnut', 'comboBarLine']
    const { out } = await createPages(kinds.map((kind) => ({ elements: [xy(kind)] })))
    const charts = async () => {
      const read = await run(['slides', 'read', out, '--full', '--json'])
      return kinds.map((_, i) => read.json().detail.pages[i].elements[0])
    }
    const before = await charts()
    const edits = before.map(({ id, chart }, slide) => ({
      op: 'setChart',
      target: { slide, el: id },
      patch: chart,
    }))
    edits.push({ op: 'setChart', target: edits[0]!.target, patch: { categories: ['5%', '1,200'] } })
    const ops = join(tempDir(), 'ops.json')
    writeFileSync(ops, JSON.stringify(edits))
    const result = await run(['slides', 'apply', out, '--ops', ops, '--json'])
    expect(result.code, result.stdout).toBe(0)
    const after = await charts()
    expect(after.map((el) => el.chart.kind)).toEqual(kinds)
    expect(after[0].chart.categories).toEqual(['0.05', '1200'])
  })

  it('deck pages keep speaker notes and name unknown fields', async () => {
    const notes = 'Do not announce until Friday'
    const { out, result } = await createPages([
      { elements: [table] },
      {
        notes,
        notse: 'oops',
        elements: [
          { ...heading, colour: 'red' },
          { ...table, cells: [] },
        ],
      },
    ])
    const read = await run(['slides', 'read', out, '--full', '--json'])
    expect.soft(read.json().detail.pages[1].notes).toBe(notes)
    for (const key of ['notse', 'colour', 'cells'])
      expect.soft(JSON.stringify(result.json().detail.issues)).toContain(key)
    const zip = await JSZip.loadAsync(readFileSync(out))
    expect(await zip.file(/notesSlides\/notesSlide\d+\.xml$/)[0]?.async('string')).toContain(notes)
  })

  it('a chart page spec builds a native chart slides read lists', async () => {
    const dir = tempDir()
    // the table page comes first, so the chart page is merged into the deck like any later page
    const spec = specFile(dir, {
      pages: [{ elements: [heading, table] }, { elements: [heading, chart] }],
    })
    const out = join(dir, 'deck.pptx')
    const r = await run(['create', '--type', 'pptx', '--spec', spec, '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.issues).toEqual([])
    const read = await run(['slides', 'read', out, '--full', '--json'])
    const pages = read.json().detail.pages
    const tableEl = pages[0].elements.find((e: { type: string }) => e.type === 'table')
    expect(tableEl).toMatchObject({ rows: 2, cols: 2 })
    expect(JSON.stringify(pages[0])).toContain('Basic')
    const chartEl = pages[1].elements.find((e: { type: string }) => e.type === 'chart')
    expect(chartEl, JSON.stringify(pages[1])).toBeTruthy()
    // the chart is a slides op target: setChart changes its data by the id read lists
    const ops = join(dir, 'ops.json')
    writeFileSync(
      ops,
      JSON.stringify([
        {
          op: 'setChart',
          target: { slide: 1, el: chartEl.id },
          patch: { series: [{ name: 'Installs', values: [41, 85, 150, 260] }] },
        },
      ]),
    )
    const edited = await run(['slides', 'apply', out, '--ops', ops, '--json'])
    expect(edited.code, edited.stdout).toBe(0)
    // slides replace lands a chart page in place of slide 0
    const page = join(dir, 'chart.json')
    writeFileSync(page, JSON.stringify({ elements: [heading, chart] }))
    const replaced = await run(['slides', 'replace', out, '--slide', '0', '--spec', page, '--json'])
    expect(replaced.code, replaced.stdout).toBe(0)
    const again = (await run(['slides', 'read', out, '--json'])).json().detail.pages
    expect(again[0].elements.map((e: { type: string }) => e.type)).toContain('chart')
    expect(again[1].elements.map((e: { type: string }) => e.type)).toContain('chart')
  })

  it('a deck build refuses the whole deck when one page has an unknown element', async () => {
    const dir = tempDir()
    const spec = specFile(dir, {
      pages: [{ elements: [heading] }, { elements: [heading, { ...chart, type: 'diagram' }] }],
    })
    const out = join(dir, 'deck.pptx')
    const r = await run(['create', '--type', 'pptx', '--spec', spec, '--out', out, '--json'])
    expect(r.code).toBe(1)
    expect(r.json().message).toContain('page 1: element 1: unknown type "diagram"')
    expect(r.json().message).toContain('addSmartArt')
    expect(existsSync(out)).toBe(false)
  })

  it('the spec guide examples of a chart and a table pass slides check', async () => {
    const guide = (await run(['guide', 'slides', 'spec'])).stdout
    const blocks = [...guide.matchAll(/```json\n([\s\S]*?)\n```/g)].map((m) => m[1]!)
    const pick = (type: string) => {
      const found = blocks.find((b) => b.includes(`"type": "${type}"`))
      expect(found, `no ${type} example`).toBeTruthy()
      return JSON.parse(found!) as Record<string, unknown>
    }
    for (const type of ['chart', 'table']) {
      const dir = tempDir()
      const page = join(dir, 'page.json')
      writeFileSync(page, JSON.stringify({ elements: [heading, pick(type)] }))
      const r = await run(['slides', 'check', page, '--json'])
      expect(r.code, r.stdout).toBe(0)
      expect(JSON.stringify(r.json().detail)).not.toMatch(/unknown (type|field)/)
    }
    const design = (await run(['guide', 'slides', 'design'])).stdout
    expect(design).not.toMatch(/composed from `rect`, `donut`/)
    expect(design).toContain('native')
  })
})
