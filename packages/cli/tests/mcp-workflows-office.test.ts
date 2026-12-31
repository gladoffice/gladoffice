// SPDX-License-Identifier: Apache-2.0
// End-to-end workflows over the real MCP server, one per office editor (Sheets, Slides,
// Design), with the calls an outside agent made in the MCP test pass of 2026-10-28:
// fixed inputs, read-back assertions, no pixels.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, isAbsolute, join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { pictureLibrary } from '../src/resources'
import { findBrowser } from '../src/formats/diagrams'
import { tempDir, writeMinimalPdf } from './helpers'

// a 4 x 3 PNG (red), enough for a picture's header and bytes
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAQAAAADCAIAAAA7ljmRAAAAEklEQVR4nGP4z8CAiwHKMDAAAA7oBf0zJJ2PAAAAAElFTkSuQmCC',
  'base64',
)

let ctx: McpContext
let client: Client
let dir: string

beforeAll(async () => {
  dir = tempDir()
  ctx = createContext({
    cwd: dir,
    env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
    log: () => {},
  })
  const server = await createMcpServer(ctx, { registry: defaultRegistry() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  client = new Client({ name: 'workflows', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  disposeContext(ctx)
})

/** a tool call; `ok` asserts it did not fail and returns its JSON */
async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args })
  const text =
    (r.content as { type: string; text?: string }[]).find((c) => c.type === 'text')?.text ?? ''
  return { isError: r.isError === true, text, json: () => JSON.parse(text) }
}
async function ok(name: string, args: Record<string, unknown>) {
  const r = await call(name, args)
  expect(r.isError, `${name}: ${r.text.slice(0, 600)}`).toBe(false)
  return r.json()
}

it('inspect and clean a PDF over MCP', async () => {
  const file = writeMinimalPdf(join(dir, 'input.pdf'), 'Visible text', { author: 'Private' })
  const out = join(dir, 'shared.pdf')
  const inventory = (await ok('inspect', { file })).detail
  expect(inventory.categories).toContainEqual(
    expect.objectContaining({ id: 'properties', default: false }),
  )
  expect((await ok('clean', { file, remove: 'all', out })).detail.removed).toContain('properties')
  expect((await ok('inspect', { file: out })).detail.categories).toEqual([])
  expect((await ok('pdf_read', { file: out })).detail.pages_read[0].text).toContain('Visible text')
})

describe('Sheets over MCP', () => {
  it('sheet_check over MCP names a broken formula and a missing sheet with their cells', async () => {
    const xlsx = join(dir, 'broken.xlsx')
    await ok('create_xlsx', {
      data: [
        ['item', 'value'],
        ['ratio', '=1/0'],
        ['linked', '=Missing!A1+1'],
      ],
      out: xlsx,
    })
    const check = (await ok('sheet_check', { file: xlsx })).detail
    const issues = check.issues as { code: string; level: string; path: string }[]
    expect(check.counts.error).toBeGreaterThan(0)
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: 'missing_sheet_ref', path: expect.stringMatching(/B3$/) }),
        expect.objectContaining({ level: 'error', path: expect.stringMatching(/B2$/) }),
      ]),
    )
  })

  it('creates a workbook, edits values, formulas and formats, checks it and round-trips CSV', async () => {
    const xlsx = join(dir, 'sales.xlsx')
    const created = await ok('create_xlsx', {
      data: [
        ['region', 'q1', 'q2', 'q3', 'total'],
        ['North', 120, 150, 90, '=SUM(B2:D2)'],
        ['South', 80, 95, 60, '=SUM(B3:D3)'],
        ['East', 140, 70, 75, '=SUM(B4:D4)'],
        ['West', 200, 210, 30, '=SUM(B5:D5)'],
      ],
      out: xlsx,
    })
    expect(created.output_path).toBe(xlsx)

    // a 2-D array is one sheet called Sheet1, not the scratch file's name
    const first = (await ok('sheet_read', { file: xlsx })).detail
    expect(first.sheet).toBe('Sheet1')
    expect(first.formulas.E2).toBe('=SUM(B2:D2)')
    expect(first.rows[1][4]).toBe(360)

    // values, a formula and formats
    await ok('sheet_apply', {
      file: xlsx,
      cells: [
        { cell: 'A6', value: 'Total' },
        { cell: 'E6', formula: 'SUM(E2:E5)', style: { bold: true } },
        { cell: 'A7', value: '=not a formula', type: 'text' },
      ],
    })
    await ok('sheet_apply', {
      file: xlsx,
      ops: [
        { op: 'formatRange', range: 'A1:E1', format: { bold: true, fillColor: '#FFF2CC' } },
        { op: 'formatRange', range: 'B2:E6', format: { numberFormat: '#,##0' } },
        { op: 'addChart', chartType: 'bar', dataRange: 'A1:D5', title: 'By quarter' },
      ],
    })
    // the row-total column sorts with its rows
    const sorted = await ok('sheet_apply', {
      file: xlsx,
      ops: [{ op: 'sortRange', range: 'A1:E5', byColumn: 'E', order: 'desc', hasHeader: true }],
    })
    expect(sorted.detail.plan).toEqual(['Sort A1:E5 by E (desc), formulas moved with their rows'])

    const read = (await ok('sheet_read', { file: xlsx, formats: true })).detail
    expect(read.rows.slice(1, 5).map((r: unknown[]) => [r[0], r[4]])).toEqual([
      ['West', 440],
      ['North', 360],
      ['East', 285],
      ['South', 235],
    ])
    expect(read.formulas.E2).toBe('=SUM(B2:D2)')
    expect(read.rows[5][4]).toBe(1320)
    expect(read.rows[6][0]).toBe('=not a formula')
    expect(read.formats.A1).toMatchObject({ bold: true })
    const chart = read.features.charts[0]
    expect(chart).toMatchObject({ id: expect.stringMatching(/^v1-/), title: 'By quarter' })

    // the chart id sheet_read lists is what editChart takes
    await ok('sheet_apply', {
      file: xlsx,
      ops: [{ op: 'editChart', chartPath: chart.id, title: 'Sales by quarter', legend: 'bottom' }],
    })
    expect((await ok('sheet_read', { file: xlsx })).detail.features.charts[0].title).toBe(
      'Sales by quarter',
    )

    // a misspelt field is refused with the closest one, and nothing is written
    const typo = await call('sheet_apply', {
      file: xlsx,
      ops: [{ op: 'formatRange', range: 'A1', format: { fontColour: '#FF0000' } }],
    })
    expect(typo.isError).toBe(true)
    expect(typo.json().detail.failures[0]).toMatchObject({
      index: 0,
      did_you_mean: 'format.fontColor',
    })

    const check = (await ok('sheet_check', { file: xlsx })).detail
    expect(check.counts.error).toBe(0)

    // CSV out holds the displayed text; back in, the plain numbers are numbers again
    const csv = join(dir, 'sales.csv')
    await ok('convert', { file: xlsx, to: 'csv', out: csv })
    const lines = readFileSync(csv, 'utf8')
      .replace(/^\uFEFF/, '')
      .trim()
      .split(/\r?\n/)
    expect(lines[0]).toBe('region,q1,q2,q3,total')
    expect(lines).toHaveLength(7)
    // another sheet by name, as the Sheets assistant's create_document makes a CSV of one sheet
    await ok('sheet_apply', {
      file: xlsx,
      ops: [
        { op: 'addSheet', name: 'Notes' },
        { op: 'setCell', sheet: 'Notes', address: 'A1', value: 'checked' },
      ],
    })
    const notes = join(dir, 'notes.csv')
    await ok('convert', { file: xlsx, to: 'csv', sheet: 'Notes', out: notes })
    const bom = String.fromCharCode(0xfeff)
    expect(readFileSync(notes, 'utf8').replace(bom, '').trim()).toBe('checked')
    const back = join(dir, 'sales-back.xlsx')
    await ok('convert', { file: csv, to: 'xlsx', out: back })
    const again = (await ok('sheet_read', { file: back })).detail
    expect(again.rows[0]).toEqual(['region', 'q1', 'q2', 'q3', 'total'])
    expect(again.rows[1][0]).toBe('West')
    expect(typeof again.rows[1][1]).toBe('number')
  }, 60_000)
})

describe('Slides over MCP', () => {
  it('creates a short deck, adds a picture to it and reads transitions back', async () => {
    const pptx = join(dir, 'short.pptx')
    const created = await ok('create_pptx', {
      ops: [
        {
          op: 'addElement',
          target: { slide: 0 },
          kind: 'textbox',
          offset: { x: '1in', y: '0.6in', cx: '8in', cy: '1in' },
          paragraphs: [{ runs: [{ text: 'Quarterly review', sizePt: 36, bold: true }] }],
        },
        { op: 'addBlankSlide', target: { slide: 0 } },
      ],
      out: pptx,
      audit: true,
    })
    expect(created.detail.audit.counts.error).toBe(0)

    // a picture into the existing deck, from a local file
    const png = join(dir, 'pic.png')
    writeFileSync(png, PNG)
    await ok('slides_apply', {
      file: pptx,
      ops: [
        {
          op: 'addPicture',
          target: { slide: 1 },
          bytes: png,
          offset: { x: '1in', y: '1in', cx: '4in', cy: '3in' },
        },
        { op: 'setTransition', target: { slide: 1 }, kind: 'fade' },
        { op: 'setHidden', target: { slide: 1 }, hidden: true },
        { op: 'addComment', target: { slide: 1 }, text: 'Check the photo credit', author: 'Ada' },
      ],
    })
    const read = (await ok('slides_read', { file: pptx, full: true })).detail
    expect(read.slides).toBe(2)
    const second = read.pages[1]
    expect(second.elements.map((e: { type: string }) => e.type)).toContain('picture')
    expect(second).toMatchObject({ transition: 'fade', hidden: true })
    expect(second.comments).toEqual([
      expect.objectContaining({ author: 'Ada', text: 'Check the photo credit' }),
    ])
    expect(read.pages[0].transition).toBeUndefined()

    // an unknown transition kind is named as such
    const slide = await call('slides_apply', {
      file: pptx,
      ops: [{ op: 'setTransition', target: { slide: 0 }, kind: 'slide' }],
    })
    expect(slide.isError).toBe(true)
    expect(slide.text).toContain('needs \\"kind\\": one of [')

    const audit = (await ok('slides_audit', { file: pptx })).detail
    expect(audit.counts.error).toBe(0)
  }, 60_000)

  it('builds a staged deck page by page and audits it', async () => {
    const deck = join(dir, 'deck')
    const text = (t: string, y: number) => ({
      type: 'text',
      x: 80,
      y,
      w: 1000,
      h: 80,
      paragraphs: [{ runs: [{ text: t, sizePt: 32, bold: true, color: '#1B2A41' }] }],
    })
    const entry = (title: string, type: string, layout: string) => ({
      title,
      type,
      layout,
      brief: `${title}: waste fell 40% and revenue grew 6% in the six months to September 2026.`,
      image_queries: [],
    })
    const start = await ok('deck_start', {
      dir: deck,
      style: '# Style\n\nPalette: #1B2A41 text on #FFFFFF, accent #E07A5F.\nFonts: Inter.',
      outline: {
        core_hook: 'Less waste, more bread',
        pages: [
          entry('Less waste, more bread', 'cover', 'cover_typography_hero'),
          entry('Thank you', 'closing', 'closing_cta'),
        ],
      },
    })
    expect(start.detail.pages).toHaveLength(2)

    const p0 = await ok('deck_page', {
      dir: deck,
      index: 0,
      page: {
        title: 'Less waste, more bread',
        type: 'cover',
        layout: 'cover_typography_hero',
        elements: [text('Less waste, more bread', 200)],
      },
    })
    expect(p0.summary).toContain('01.json')
    expect(p0.detail.hint).toContain('page 1')
    const p1 = await ok('deck_page', {
      dir: deck,
      index: 1,
      page: {
        title: 'Thank you',
        type: 'closing',
        layout: 'closing_cta',
        elements: [text('Thank you', 300)],
      },
    })
    expect(p1.detail.hint).toContain('deck_build')

    const built = await ok('deck_build', { dir: deck })
    const pptx = built.output_path as string
    expect(pptx).toBe(join(deck, 'deck.pptx'))
    const audit = (await ok('slides_audit', { file: pptx })).detail
    expect(audit.counts.error).toBe(0)
    const read = (await ok('slides_read', { file: pptx, full: true })).detail
    expect(read.slides).toBe(2)
    expect(JSON.stringify(read.pages[1])).toContain('Thank you')
  }, 60_000)
})

describe('Design over MCP', () => {
  it('creates a design, edits and checks it', async () => {
    const glad = join(dir, 'blank.glad')
    await ok('design_create', { blank: '1080x1350', kind: 'design', out: glad })
    await ok('design_apply', {
      file: glad,
      ops: [
        { op: 'setBackground', page: 0, fill: '#1B2A41' },
        {
          op: 'addElement',
          page: 0,
          element: {
            type: 'text',
            id: 'title',
            text: 'Backen am Samstag',
            x: 80,
            y: 120,
            width: 900,
            fontSize: 72,
            color: '#FFFFFF',
          },
        },
        {
          op: 'addElement',
          page: 0,
          element: {
            type: 'text',
            id: 'mail',
            text: 'backen@kornfeld.example',
            x: 80,
            y: 1200,
            width: 900,
            fontSize: 32,
            color: '#FFFFFF',
          },
        },
        // case counts: the address keeps its lower-case word
        { op: 'findReplace', find: 'Backen', replace: 'Bake' },
      ],
    })
    const read = (await ok('design_read', { file: glad })).detail
    const texts = JSON.stringify(read)
    expect(texts).toContain('Bake am Samstag')
    expect(texts).toContain('backen@kornfeld.example')
    const check = (await ok('design_check', { file: glad })).detail
    expect(check.issues.filter((i: { code: string }) => i.code === 'contrast')).toEqual([])
  }, 60_000)

  it.skipIf(!findBrowser())(
    'the convert tool writes an MP4 from a video',
    async () => {
      // docs/spec/video.md, 6, MP4 from the CLI and MCP: the app's export in the local Chrome
      const glad = join(dir, 'clip.glad')
      await ok('design_create', { blank: '320x180', kind: 'video', out: glad })
      await ok('design_apply', {
        file: glad,
        ops: [
          { op: 'setSceneLength', page: 0, length: 1000 },
          {
            op: 'addElement',
            page: 0,
            element: { type: 'text', id: 't', text: 'Hi', x: 20, y: 20 },
          },
          { op: 'addAudioClip', sound: 'pop', start: 100 },
          { op: 'addCaption', start: 0, end: 900, text: 'Hello' },
        ],
      })
      const mp4 = join(dir, 'clip.mp4')
      const r = await ok('convert', {
        file: glad,
        to: 'mp4',
        out: mp4,
        fps: 10,
        resolution: '180',
        srt: true,
      })
      expect(r.detail).toMatchObject({
        width: 320,
        height: 180,
        fps: 10,
        frames: 10,
        captions: true,
      })
      expect(r.detail.audio_codec).toMatch(/^(aac|opus)$/)
      expect(readFileSync(mp4).subarray(4, 8).toString('latin1')).toBe('ftyp')
      expect(readFileSync(join(dir, 'subtitles-clip.srt'), 'utf8')).toContain('Hello')
    },
    180_000,
  )

  it('finds a template, checks it unedited, applies it and writes content into it', async () => {
    const hits = (
      await ok('design_templates', { query: 'bakery poster', kind: 'design', limit: 20 })
    ).detail
    expect(JSON.stringify(hits)).toContain('poster-sauerteig-48-stunden-tl026')

    // an unedited library template has no contrast findings: its cards are measured as cards
    const poster = join(dir, 'poster.glad')
    await ok('design_create', { template: 'poster-sauerteig-48-stunden-tl026', out: poster })
    const check = (await ok('design_check', { file: poster })).detail
    expect(check.issues.filter((i: { code: string }) => i.code === 'contrast')).toEqual([])

    // keep the content, take another template's design
    const talk = join(dir, 'talk.glad')
    await ok('design_create', { blank: '1920x1080', kind: 'deck', out: talk })
    const applied = await ok('design_apply_template', {
      file: talk,
      template: 'presentation-bakery-quarter-g6231',
      sample_content: true,
    })
    expect(applied.output_path ?? talk).toBe(talk)
    expect((await ok('design_read', { file: talk })).detail.pages.length).toBeGreaterThan(1)

    // a three-item agenda fills the agenda page's three items: one slide, nothing left over
    const written = await ok('design_write', {
      file: talk,
      template: 'presentation-bakery-quarter-g6231',
      pages: [
        {
          role: 'title',
          title: 'Less waste, more bread',
          subtitle: 'Six months at Miller',
          date: 'October 2026',
        },
        {
          role: 'agenda',
          title: 'Today',
          items: [
            { heading: 'What we changed', body: 'Forecasts' },
            { heading: 'The numbers', body: 'Waste and revenue' },
            { heading: 'Next steps', body: 'Two more shops' },
          ],
        },
        { role: 'closing', title: 'Thank you', contact: 'ops@miller.example' },
      ],
    })
    expect(written.detail.unplaced ?? []).toEqual([])
    expect(written.detail.split ?? 0).toBe(0)
    const pages = (await ok('design_read', { file: talk })).detail.pages
    expect(pages).toHaveLength(3)
    const agenda = JSON.stringify(pages[1])
    for (const t of ['Today', 'What we changed', 'The numbers', 'Next steps', 'Two more shops']) {
      expect(agenda).toContain(t)
    }
  }, 60_000)
})

describe.skipIf(!pictureLibrary())('Library pictures over MCP', () => {
  type Hit = { id: string; path: string; kind: string; aspect: number; description?: string }

  it('picture search lists library pictures with existing local paths', async () => {
    const found = await client.callTool({
      name: 'design_pictures',
      arguments: { query: 'coffee cup', orientation: 'landscape', limit: 3, previews: true },
    })
    expect(found.isError).not.toBe(true)
    const content = found.content as { type: string; text?: string; mimeType?: string }[]
    const hits: Hit[] = JSON.parse(content.find((c) => c.type === 'text')!.text!).detail.pictures
    expect(hits).toHaveLength(3)
    for (const hit of hits) {
      expect(isAbsolute(hit.path) && existsSync(hit.path), hit.path).toBe(true)
      expect(basename(hit.path)).toBe(hit.id)
      expect(hit.aspect).toBeGreaterThan(1.1)
      expect(['photo', 'illustration', 'cut-out']).toContain(hit.kind)
    }
    expect(hits.some((h) => /coffee|cup|drink|tea/i.test(h.description ?? ''))).toBe(true)
    // the previews come back as images a model can look at
    expect(content.filter((c) => c.type === 'image').length).toBeGreaterThan(0)
  }, 60_000)

  it('picture search finds pictures for a topic in another language', async () => {
    const hits: Hit[] = (await ok('design_pictures', { query: '宠物', limit: 5 })).detail.pictures
    expect(hits.length).toBeGreaterThan(0)
    expect(hits.every((h) => existsSync(h.path))).toBe(true)
  }, 60_000)

  it('design_pictures with a kind lists textures and decorations', async () => {
    const textures: Hit[] = (
      await ok('design_pictures', { query: 'paper', kind: 'texture', limit: 5 })
    ).detail.pictures
    expect(textures.length).toBeGreaterThan(0)
    expect(textures.every((h) => h.kind === 'texture' && existsSync(h.path))).toBe(true)
    const decorations: Hit[] = (
      await ok('design_pictures', { query: 'frame', kind: 'decoration', limit: 5 })
    ).detail.pictures
    expect(decorations.length).toBeGreaterThan(0)
    expect(decorations.every((h) => h.kind === 'decoration')).toBe(true)
    // without a kind: pictures of a subject, as before
    const plain: Hit[] = (await ok('design_pictures', { query: 'paper', limit: 20 })).detail
      .pictures
    expect(plain.every((h) => ['photo', 'illustration', 'cut-out'].includes(h.kind))).toBe(true)
    const any: Hit[] = (
      await ok('design_pictures', { query: 'paper texture', kind: 'any', limit: 20 })
    ).detail.pictures
    expect(any.some((h) => h.kind === 'texture')).toBe(true)
    const wrong = await call('design_pictures', { query: 'paper', kind: 'photo' })
    expect(wrong.isError).toBe(true)
  }, 60_000)

  it('a library picture path goes into a deck with addPicture and into a design as an image src', async () => {
    const [hit] = (await ok('design_pictures', { query: 'flowers', limit: 1 })).detail
      .pictures as Hit[]
    expect(hit).toBeDefined()

    const pptx = join(dir, 'pictures.pptx')
    await ok('create_pptx', {
      ops: [{ op: 'addBlankSlide', target: { slide: 0 } }],
      out: pptx,
    })
    await ok('slides_apply', {
      file: pptx,
      ops: [
        {
          op: 'addPicture',
          target: { slide: 1 },
          bytes: hit!.path,
          offset: { x: '1in', y: '1in', cx: '4in', cy: `${(4 / hit!.aspect).toFixed(2)}in` },
        },
      ],
    })
    const slide = (await ok('slides_read', { file: pptx })).detail.pages[1]
    expect(slide.elements.map((e: { type: string }) => e.type)).toContain('picture')

    // a .glad image takes the path, or the picture id, and embeds the file
    const glad = join(dir, 'pictures.glad')
    await ok('design_create', { blank: '1080x1080', out: glad })
    await ok('design_apply', {
      file: glad,
      ops: [
        {
          op: 'addElement',
          page: 0,
          element: { type: 'image', id: 'byPath', src: hit!.path, width: 400, height: 300 },
        },
        {
          op: 'addElement',
          page: 0,
          element: { type: 'image', id: 'byId', width: 400, height: 300 },
        },
        { op: 'updateElement', id: 'byId', set: { src: hit!.id } },
      ],
    })
    const els = (await ok('design_read', { file: glad })).detail.pages[0].elements as {
      id: string
      src?: string
    }[]
    for (const id of ['byPath', 'byId'])
      expect(els.find((e) => e.id === id)?.src).toMatch(/^image\/(webp|svg\+xml|png|jpeg) data URL/)

    // anything else is refused with the op's index, and the file is left alone
    const bad = await call('design_apply', {
      file: glad,
      ops: [{ op: 'updateElement', id: 'byId', set: { src: join(dir, 'missing.webp') } }],
    })
    expect(bad.isError).toBe(true)
    expect(bad.text).toContain('missing.webp')
  }, 60_000)
})
