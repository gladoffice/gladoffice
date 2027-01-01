// SPDX-License-Identifier: Apache-2.0
// A design's and a deck's headless exports (docs/spec/conversions.md, Headless exports): the
// Export dialog's own PDF, page pictures, PowerPoint, website and HyperFrames exports run in
// the local Chrome by `convert` and the MCP `convert`. Skipped where there is no browser.
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { strFromU8, unzipSync } from 'fflate'
import { PNG } from 'pngjs'
import { beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { missingAltWarning, pptxLossWarnings } from '../src/exports/design'
import { findBrowser } from '../src/formats/diagrams'
import { createContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { readGladFile, run, tempDir, writeGladFile } from './helpers'

const browser = !!findBrowser()
const PPTX = join(__dirname, '../../pptx-engine/tests/fixtures/01_standard_business.pptx')

let dir: string

/** a new design of `kind` and `size`, with `ops` applied; its path */
async function design(
  name: string,
  kind: string,
  size: string,
  ops: unknown[],
  edit?: (doc: any) => void,
) {
  const file = join(dir, `${name}.glad`)
  const made = await run([
    'design',
    'create',
    '--kind',
    kind,
    '--blank',
    size,
    '--out',
    file,
    '--json',
  ])
  expect(made.code, made.stdout).toBe(0)
  if (ops.length) {
    const opsFile = join(dir, `${name}-ops.json`)
    writeFileSync(opsFile, JSON.stringify(ops))
    const applied = await run(['design', 'apply', file, '--ops', opsFile, '--json'])
    expect(applied.code, applied.stdout).toBe(0)
  }
  if (edit) {
    const doc = await readGladFile(file)
    edit(doc)
    await writeGladFile(file, doc)
  }
  return file
}

const text = (page: number, id: string, value: string) => ({
  op: 'addElement',
  page,
  element: {
    type: 'text',
    id,
    text: value,
    x: 80,
    y: 80,
    width: 900,
    fontSize: 64,
    fontFamily: 'Inter',
  },
})

/** a picture element as a .glad file holds it */
const picture = {
  type: 'image',
  x: 0,
  y: 0,
  width: 400,
  height: 300,
  rotation: 0,
  opacity: 1,
  src: '',
  cropX: 0.5,
  cropY: 0.5,
  cropScale: 1,
}

/** a PDF's page count and its text layer, read by PDFium (`pdf read`) */
async function pdfText(path: string): Promise<{ pages: number; text: string }> {
  const r = await run(['pdf', 'read', path, '--full', '--json'])
  expect(r.code, r.stdout).toBe(0)
  const { pages, pages_read } = r.json().detail
  return { pages, text: pages_read.map((p: { text: string }) => p.text).join('\n') }
}

const convert = (args: string[]) => run(['convert', ...args, '--json'], { cwd: dir })

let deck: string
let post: string

beforeAll(async () => {
  dir = tempDir()
  deck = await design('deck', 'deck', '1280x720', [
    text(0, 'a', 'First slide'),
    { op: 'addPage' },
    text(1, 'b', 'Second slide'),
    { op: 'addPage' },
    text(2, 'c', 'Third slide'),
  ])
  post = await design('post', 'design', '600x400', [text(0, 'p', 'Rain, kept')])
}, 120_000)

describe.skipIf(!browser)('design and deck exports (convert)', () => {
  it("convert glad→pdf writes the app's PDF with a page per page and real text", async () => {
    const out = join(dir, 'deck.pdf')
    const r = await convert([deck, '--to', 'pdf', '--out', out])
    expect(r.code, r.stdout).toBe(0)
    expect(readFileSync(out).subarray(0, 5).toString('latin1')).toBe('%PDF-')
    // the text is real text in an embedded subset of Inter, not left in the picture
    const { pages, text } = await pdfText(out)
    expect(pages).toBe(3)
    expect(text).toContain('Second slide')
    expect(r.json().detail).toMatchObject({ format: 'pdf', pages: 3, text_in_picture: [] })
  }, 120_000)

  it('a hidden slide stays out of PDF, SVG and handouts unless --pages names it', async () => {
    const hidden = await design(
      'hidden',
      'deck',
      '1920x1080',
      [
        { op: 'addPage' },
        { op: 'addPage' },
        ...[0, 1, 2].map((i) => text(i, `t${i}`, `Slide${i}`)),
      ],
      (doc) => {
        doc.pages[1].hidden = true
        doc.pages[1].notes = 'SECRETNOTES'
      },
    )
    const to = async (target: string, ...more: string[]) => {
      const r = await convert([
        hidden,
        '--to',
        target,
        '--out',
        join(dir, `hidden.${target}`),
        ...more,
      ])
      expect(r.code, r.stdout).toBe(0)
      return r.json().detail
    }
    expect(await to('pdf')).toMatchObject({ pages: 2, hidden_left_out: [2] })
    expect(await to('svg')).toMatchObject({ pages: 2, hidden_left_out: [2] })
    const handouts = await run([
      ...['convert', hidden, '--to', 'handouts', '--out', join(dir, 'hidden.docx'), '--json'],
    ])
    expect(handouts.json().detail).toMatchObject({ slides: 2, hidden_left_out: [2] })
    const xml = strFromU8(unzipSync(readFileSync(join(dir, 'hidden.docx')))['word/document.xml']!)
    expect(xml).toContain('Slide 3')
    expect(xml).not.toMatch(/Slide 2|SECRETNOTES/)
    const named = await to('pdf', '--pages', '2', '--force')
    expect(named.pages).toBe(1)
    expect(named).not.toHaveProperty('hidden_left_out')
  }, 240_000)

  it('convert glad→pdf takes --pages and glad→png --transparent', async () => {
    const out = join(dir, 'some.pdf')
    const r = await convert([deck, '--to', 'pdf', '--pages', '2-3', '--out', out])
    expect(r.code, r.stdout).toBe(0)
    const { pages, text } = await pdfText(out)
    expect([pages, text.includes('First slide'), text.includes('Third slide')]).toEqual([
      2,
      false,
      true,
    ])
    const clear = join(dir, 'clear.png')
    const png = await convert([
      post,
      '--to',
      'png',
      '--transparent',
      '--scale',
      '1',
      '--out',
      clear,
    ])
    expect(png.code, png.stdout).toBe(0)
    // the corner, where the page's white was, lets what is under it through
    expect(PNG.sync.read(readFileSync(clear)).data[3]).toBe(0)
  }, 120_000)

  it('convert pptx→pdf writes a page per slide', async () => {
    const source = join(dir, 'business.pptx')
    copyFileSync(PPTX, source)
    const r = await convert([source, '--to', 'pdf', '--scale', '1'])
    expect(r.code, r.stdout).toBe(0)
    expect((await pdfText(join(dir, 'business.pdf'))).pages).toBe(5)
  }, 120_000)

  it('convert glad→png writes one file for one page', async () => {
    const r = await convert([post, '--to', 'png'])
    expect(r.code, r.stdout).toBe(0)
    const out = join(dir, 'post.png')
    expect(r.json().output_path).toBe(out)
    // the dialog's default Quality 2: twice the page size
    const png = PNG.sync.read(readFileSync(out))
    expect([png.width, png.height]).toEqual([1200, 800])
  }, 120_000)

  it('convert pptx→png and glad→jpg write numbered pages into a folder', async () => {
    const source = join(dir, 'slides.pptx')
    copyFileSync(PPTX, source)
    const shots = join(dir, 'shots')
    const r = await convert([source, '--to', 'png', '--out', shots, '--scale', '1'])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().output_path).toBe(shots)
    expect(readdirSync(shots).sort()).toEqual([1, 2, 3, 4, 5].map((n) => `slides-0${n}.png`))
    const jpg = await convert([deck, '--to', 'jpg', '--scale', '1'])
    expect(jpg.code, jpg.stdout).toBe(0)
    for (const n of [1, 2, 3]) {
      const file = readFileSync(join(dir, `deck-0${n}.jpg`))
      expect([...file.subarray(0, 3)]).toEqual([0xff, 0xd8, 0xff])
    }
    expect(jpg.json().detail).toMatchObject({ format: 'jpg', pages: 3, quality: 92 })
  }, 180_000)

  it('convert glad→jpg takes --quality', async () => {
    const low = await convert([
      post,
      '--to',
      'jpg',
      '--out',
      join(dir, 'low.jpg'),
      '--quality',
      '20',
    ])
    const high = await convert([
      post,
      '--to',
      'jpg',
      '--out',
      join(dir, 'high.jpg'),
      '--quality',
      '100',
    ])
    expect(low.code, low.stdout).toBe(0)
    expect(high.code, high.stdout).toBe(0)
    expect(readFileSync(join(dir, 'low.jpg')).length).toBeLessThan(
      readFileSync(join(dir, 'high.jpg')).length,
    )
    const bad = await convert([
      post,
      '--to',
      'jpg',
      '--out',
      join(dir, 'bad.jpg'),
      '--quality',
      '0',
    ])
    expect(bad.json().code).toBe('invalid_argument')
  }, 180_000)

  it('convert glad→pptx writes a slide per page', async () => {
    const r = await convert([deck, '--to', 'pptx'])
    expect(r.code, r.stdout).toBe(0)
    const files = unzipSync(new Uint8Array(readFileSync(join(dir, 'deck.pptx'))))
    const slides = Object.keys(files).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n))
    expect(slides).toHaveLength(3)
    expect(strFromU8(files['ppt/slides/slide2.xml']!)).toContain('Second slide')
    expect(r.json().detail).toMatchObject({ format: 'pptx', slides: 3, skipped: 0 })
  }, 120_000)

  it('convert glad→html writes the website folder with @media, the computed-result script, its title and language', async () => {
    const r = await convert([await siteFile(), '--to', 'html'])
    expect(r.code, r.stdout).toBe(0)
    // a site's default is the dialog's folder, named as the dialog names it
    const out = join(dir, 'site-html.zip')
    expect(r.json().output_path).toBe(out)
    const files = unzipSync(new Uint8Array(readFileSync(out)))
    const index = strFromU8(files['index.html']!)
    expect(index).toMatch(/<html lang="en"/)
    expect(index).toContain('<title>Harbour</title>')
    expect(index).toContain('<meta name="viewport"')
    const css = Object.keys(files)
      .filter((n) => n.endsWith('.css'))
      .map((n) => strFromU8(files[n]!))
      .join('\n')
    expect(css).toMatch(/@media \(max-width:\d+(\.\d+)?px\)/)
    // the calculated result recomputes in the page
    expect(index).toContain('data-calc')
    expect(strFromU8(files['js/site.js']!)).toContain("querySelectorAll('[data-calc]')")
    expect(r.json().detail).toMatchObject({ kind: 'site', pages: ['index.html'] })
  }, 120_000)

  it('convert glad→html --html-format single writes one file', async () => {
    const out = join(dir, 'one.html')
    const r = await convert([
      await siteFile(),
      '--to',
      'html',
      '--html-format',
      'single',
      '--out',
      out,
    ])
    expect(r.code, r.stdout).toBe(0)
    const html = readFileSync(out, 'utf8')
    expect(html.slice(0, 15).toLowerCase()).toBe('<!doctype html>')
    expect(html).toMatch(/@media \(max-width:/)
    expect(html).toContain('data-calc')
  }, 120_000)

  it('convert glad→hyperframes is the video composition and zip stays its alias', async () => {
    const r = await convert([post, '--to', 'hyperframes'])
    expect(r.code, r.stdout).toBe(0)
    const out = join(dir, 'post-hyperframes.zip')
    expect(r.json().output_path).toBe(out)
    expect(r.json().detail.format).toMatch(/video composition.*not a website/)
    expect(strFromU8(unzipSync(new Uint8Array(readFileSync(out)))['index.html']!)).toContain(
      'data-composition-id',
    )
    const zip = await convert([post, '--to', 'zip'])
    expect(zip.code, zip.stdout).toBe(0)
    expect(existsSync(join(dir, 'post.zip'))).toBe(true)
  }, 120_000)

  it('convert glad→pptx names the slides clicks cannot carry, and --exact writes them as clips', async () => {
    const add = [text(0, 'late', 'Late')]
    const source = await design('timed', 'deck', '1280x720', add, (doc) => {
      const page = doc.pages[0]
      page.timeline = { length: 1000, segments: [{ start: 0 }, { start: 500 }] }
      const [late] = page.elements
      late.animation = {
        effect: 'fade',
        duration: 400,
        delay: 0,
        trigger: 'auto',
        order: 0,
        at: 300,
      }
    })
    const clicks = await convert([source, '--to', 'pptx', '--out', join(dir, 'clicks.pptx')])
    expect(clicks.code, clicks.stdout).toBe(0)
    expect(clicks.json().warnings.map((w: { code: string }) => w.code)).toContain(
      'slides_beyond_clicks',
    )
    const out = join(dir, 'clips.pptx')
    const clips = await convert([source, '--to', 'pptx', '--exact', '--out', out])
    expect(clips.code, clips.stdout).toBe(0)
    expect(clips.json().detail).toMatchObject({ clips: [1], lost: [] })
    const files = Object.keys(unzipSync(new Uint8Array(readFileSync(out))))
    expect(files.filter((name) => name.endsWith('.mp4'))).toHaveLength(2)
  }, 180_000)

  it("convert glad→handouts and pptx→handouts write Slides' handouts in Word", async () => {
    const r = await convert([deck, '--to', 'handouts'])
    expect(r.code, r.stdout).toBe(0)
    // the dialog's name: <name>-handouts.docx
    const out = join(dir, 'deck-handouts.docx')
    expect(r.json().output_path).toBe(out)
    expect(r.json().detail).toMatchObject({ format: 'handouts (docx)', slides: 3 })
    const files = unzipSync(new Uint8Array(readFileSync(out)))
    const xml = strFromU8(files['word/document.xml']!)
    expect(xml).toContain('Slide 3')
    expect(Object.keys(files).filter((n) => /^word\/media\/./.test(n))).toHaveLength(3)
    const copy = join(dir, 'business.pptx')
    copyFileSync(PPTX, copy)
    const named = join(dir, 'notes.docx')
    const p = await convert([copy, '--to', 'handouts', '--out', named])
    expect(p.code, p.stdout).toBe(0)
    expect(p.json().output_path).toBe(named)
    expect(p.json().detail.slides).toBeGreaterThan(1)
  }, 180_000)

  it('convert glad→astro writes a website as an Astro project', async () => {
    const r = await convert([await siteFile(), '--to', 'astro'])
    expect(r.code, r.stdout).toBe(0)
    const out = join(dir, 'site-astro.zip')
    expect(r.json().output_path).toBe(out)
    expect(r.json().detail).toMatchObject({ format: 'Astro project (zip)', kind: 'site' })
    const files = Object.keys(unzipSync(new Uint8Array(readFileSync(out))))
    expect(files).toEqual(expect.arrayContaining(['package.json', 'astro.config.mjs']))
    expect(files.some((n) => n.startsWith('src/pages/'))).toBe(true)
  }, 120_000)

  it('convert glad→remotion and pptx→remotion write a deck as a Remotion project', async () => {
    const r = await convert([deck, '--to', 'remotion'])
    expect(r.code, r.stdout).toBe(0)
    // the dialog's name: <name>-remotion.zip
    const out = join(dir, 'deck-remotion.zip')
    expect(r.json().output_path).toBe(out)
    expect(r.json().detail).toMatchObject({ kind: 'deck' })
    const files = unzipSync(new Uint8Array(readFileSync(out)))
    expect(Object.keys(files)).toEqual(
      expect.arrayContaining([
        'package.json',
        'src/Root.tsx',
        'src/Video.tsx',
        'src/scenes/Scene1.tsx',
        'src/scenes/Scene3.tsx',
      ]),
    )
    // three slides of 5 s at 30 fps
    expect(strFromU8(files['src/Root.tsx']!)).toContain('durationInFrames={450}')
    const source = join(dir, 'talk.pptx')
    copyFileSync(PPTX, source)
    const p = await convert([source, '--to', 'remotion'])
    expect(p.code, p.stdout).toBe(0)
    expect(p.json().output_path).toBe(join(dir, 'talk-remotion.zip'))
    // a template or a macro-enabled deck opens as the deck it holds
    const template = join(dir, 'template.potx')
    copyFileSync(PPTX, template)
    const t = await convert([template, '--to', 'remotion'])
    expect(t.code, t.stdout).toBe(0)
    expect(t.json().detail).toMatchObject({ kind: 'deck' })
  }, 240_000)

  it('the MCP convert tool exports a deck as a Remotion project', async () => {
    const ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'design-exports', version: '0' })
    await client.connect(b)
    const out = join(dir, 'mcp-remotion.zip')
    const r = (await client.callTool({
      name: 'convert',
      arguments: { file: deck, to: 'remotion', out },
    })) as { content: { type: string; text: string }[]; isError?: boolean }
    expect(r.isError, r.content[0]?.text).toBeFalsy()
    expect(JSON.parse(r.content[0]!.text).detail).toMatchObject({ kind: 'deck' })
    expect(Object.keys(unzipSync(new Uint8Array(readFileSync(out))))).toContain('src/Video.tsx')
    await client.close()
  }, 180_000)

  it('the MCP convert tool exports a design to PDF and PNG', async () => {
    const ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'design-exports', version: '0' })
    await client.connect(b)
    const call = async (args: Record<string, unknown>) => {
      const r = (await client.callTool({ name: 'convert', arguments: args })) as {
        content: { type: string; text: string }[]
        isError?: boolean
      }
      expect(r.isError, r.content[0]?.text).toBeFalsy()
      return JSON.parse(r.content[0]!.text)
    }
    const pdf = await call({ file: deck, to: 'pdf', out: join(dir, 'mcp.pdf'), scale: 1 })
    expect(pdf.detail.pages).toBe(3)
    expect((await pdfText(join(dir, 'mcp.pdf'))).pages).toBe(3)
    const png = await call({ file: post, to: 'png', out: join(dir, 'mcp.png'), scale: 1 })
    expect(png.detail.files).toEqual([join(dir, 'mcp.png')])
    await client.close()
  }, 180_000)
})

describe('design and deck exports without the browser', () => {
  it('the PowerPoint warning names each element left out and counts no animation', () => {
    const lost = [
      { slide: 4, kind: 'embed' },
      { slide: 6, kind: 'picture' },
    ]
    const [skipped, changed, replaced, shapes] = pptxLossWarnings({
      lost,
      effects: ['text-rise', 'block-slam'],
      workbooks: 2,
      smartArtAsShapes: [3],
    })
    expect(skipped).toMatchObject({ code: 'elements_skipped' })
    expect(skipped!.message).toBe(
      '2 element(s) could not be exported to PowerPoint and were left out: slide 4 embed, slide 6 picture',
    )
    expect(changed).toMatchObject({ code: 'animations_changed' })
    expect(changed!.message).toContain('text-rise, block-slam')
    expect(replaced).toMatchObject({ code: 'chart_workbooks_replaced' })
    expect(replaced!.message).toMatch(/^2 chart\(s\)/)
    expect(shapes).toMatchObject({ code: 'smartart_as_shapes' })
    expect(shapes!.message).toMatch(/slide 3$/)
    const none = { lost: [], effects: [], workbooks: 0, smartArtAsShapes: [] }
    expect(pptxLossWarnings(none)).toEqual([])
    expect(pptxLossWarnings({ ...none, scaled: true })).toMatchObject([{ code: 'pages_scaled' }])
  })

  it('the HTML export of a website warns about pictures without alt text', async () => {
    const file = await design('alt', 'site', '1440x900', [], (doc) => {
      doc.pages[0].name = 'Home'
      doc.pages[0].elements.push(
        { ...picture, id: 'a', name: 'Harbour photo' },
        { ...picture, id: 'b', alt: '' },
        { ...picture, id: 'c', alt: 'Boats at dawn' },
      )
    })
    const doc = await readGladFile(file)
    expect(missingAltWarning(doc)).toEqual({
      code: 'missing_alt',
      message: 'pictures without alt text: Home: Harbour photo',
      suggestion: expect.any(String),
    })
    doc.pages[0].elements = doc.pages[0].elements.filter((e: { id: string }) => e.id !== 'a')
    expect(missingAltWarning(doc)).toBeNull()
  })

  it('convert glad→pptx refuses a website', async () => {
    const site = await design('refused', 'site', '1440x900', [])
    const r = await convert([site, '--to', 'pptx'])
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({ code: 'unsupported' })
    expect(r.json().suggestion).toContain('--to html')
  })

  it('convert glad→hugo writes a website as a Hugo project', async () => {
    const r = await convert([await siteFile(), '--to', 'hugo'])
    expect(r.code, r.stderr).toBe(0)
    expect(r.json().detail).toMatchObject({ format: 'Hugo project (zip)', kind: 'site' })
    const files = Object.keys(unzipSync(readFileSync(join(dir, 'site-hugo.zip'))))
    expect(files).toEqual(expect.arrayContaining(['hugo.toml', 'layouts/baseof.html']))
  }, 120_000)

  it('convert refuses handouts of a design and an Astro project of a deck', async () => {
    const handouts = await convert([post, '--to', 'handouts'])
    expect(handouts.json()).toMatchObject({ code: 'unsupported' })
    expect(handouts.json().suggestion).toContain('--to docx')
    const astro = await convert([deck, '--to', 'astro'])
    expect(astro.json()).toMatchObject({ code: 'unsupported' })
    expect(astro.json().suggestion).toContain('--to html')
  })

  it('convert refuses a Remotion project of a design', async () => {
    const r = await convert([post, '--to', 'remotion'])
    expect(r.json()).toMatchObject({ code: 'unsupported' })
    expect(r.json().suggestion).toContain('--to hyperframes')
  })

  it('convert refuses a page range or seconds per page it cannot use', async () => {
    const out = (ext: string) => ['--out', join(dir, `refused.${ext}`)]
    const pages = await convert([deck, '--to', 'pdf', '--pages', '4', ...out('pdf')])
    expect(pages.code, pages.stdout).toBe(1)
    expect(pages.json().message).toBe(
      '--pages: "4" is not a page range of this document (1-3), such as 1-3, 5',
    )
    const slides = await convert([deck, '--to', 'pptx', '--pages', '1', ...out('pptx')])
    expect(slides.json().message).toBe('--pages: pptx is always the whole document')
    const seconds = await convert([deck, '--to', 'mp4', '--seconds-per-page', '0', ...out('mp4')])
    expect(seconds.json().message).toBe('--seconds-per-page 0 is not from 1 to 60')
  })

  it.skipIf(browser)('every design export without a browser names Chrome', async () => {
    const r = await convert([post, '--to', 'pdf'])
    expect(r.json().code).toBe('unsupported')
    expect(r.json().message).toMatch(/Chrome, Chromium or Edge/)
  })
})

let site: Promise<string> | undefined
const siteFile = () => (site ??= siteWithBreakpoint())

/**
 * A one-page website laid out by auto layout, a text smaller on a phone (a breakpoint, so
 * `@media`) and a calculated result (its script).
 */
function siteWithBreakpoint() {
  return design(
    'site',
    'site',
    '1440x900',
    [
      { op: 'renameDocument', name: 'Harbour' },
      text(0, 'title', 'Harbour rain'),
      { op: 'addNumberInput', page: 0, name: 'roofs', value: 200, y: 300 },
      { op: 'addResult', page: 0, formula: 'roofs * 1200', prefix: '$', y: 400 },
    ],
    (doc) => {
      const page = doc.pages[0]
      page.autoLayout = {
        direction: 'column',
        gap: 0,
        padding: { t: 0, r: 0, b: 0, l: 0 },
        align: 'start',
        justify: 'start',
      }
      const title = page.elements.find((e: { id: string }) => e.id === 'title')
      title.layout = { width: 'fill' }
      title.responsive = { phone: { fontSize: 32 } }
    },
  )
}
