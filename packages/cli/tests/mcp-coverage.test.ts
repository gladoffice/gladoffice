// SPDX-License-Identifier: Apache-2.0
// MCP coverage (docs/spec/agent-editors.md, MCP coverage): every tool the server registers
// is called through the server by some test, every op-batch tool refuses a bad op with its
// index, reason and a hint without writing, and every render path writes the format it names.
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { PNG } from 'pngjs'
import { defaultRegistry } from '../src/cli'
import { FEATURE_BETA_FORMATS } from '@gladoffice/platform/features'
import { findBrowser } from '../src/formats/diagrams'
import { LIVE_STATIC_TOOLS } from '../src/mcp/live'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { pictureLibrary, svgAssetLibrary } from '../src/resources'
import { tempDir, writeMinimalPdf } from './helpers'
import { FAKE_TOOLS, liveEnv, shortHome, startFakeApp } from './live-helpers'

// every tool, the 3D ones too, with the 3D switch on (docs/spec/scene3d.md, Feature switch)
vi.mock('@gladoffice/platform/features', () => ({
  FEATURE_3D: true,
  FEATURE_SVG: true,
  FEATURE_VIDEO: true,
  FEATURE_BETA_FORMATS: false,
  FEATURE_LIVING: true,
}))

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

/**
 * Every tool the server registers, and the test file that calls it through the server.
 * A new tool fails the guard below until a test calls it and it is listed here.
 */
const COVERED: Record<string, string> = {
  info: 'mcp.test.ts',
  convert: 'mcp-workflows-docs.test.ts',
  export: 'export-front.test.ts',
  create_docx: 'mcp-workflows-docs.test.ts',
  create_xlsx: 'mcp-workflows-office.test.ts',
  create_pptx: 'mcp-workflows-office.test.ts',
  docs_read: 'mcp-workflows-docs.test.ts',
  docs_apply: 'mcp-workflows-docs.test.ts',
  docs_check: 'mcp-workflows-docs.test.ts',
  merge: 'mcp-coverage.test.ts',
  inspect: 'mcp-coverage.test.ts',
  clean: 'mcp-coverage.test.ts',
  pdf_read: 'mcp.test.ts',
  sheet_read: 'mcp-workflows-office.test.ts',
  sheet_apply: 'mcp-workflows-office.test.ts',
  sheet_check: 'mcp-workflows-office.test.ts',
  slides_read: 'mcp-workflows-office.test.ts',
  slides_apply: 'mcp-workflows-office.test.ts',
  slides_audit: 'mcp-workflows-office.test.ts',
  slides_check: 'mcp-coverage.test.ts',
  slides_replace: 'mcp-coverage.test.ts',
  render: 'mcp-coverage.test.ts',
  design_read: 'mcp-workflows-office.test.ts',
  design_apply: 'mcp-workflows-office.test.ts',
  design_check: 'mcp-workflows-office.test.ts',
  design_create: 'mcp-workflows-office.test.ts',
  style_prompt: 'catalog-parity.ts',
  design_templates: 'mcp-workflows-office.test.ts',
  design_pictures: 'mcp-workflows-office.test.ts',
  design_apply_template: 'mcp-workflows-office.test.ts',
  design_write: 'mcp-workflows-office.test.ts',
  text_read: 'mcp-coverage.test.ts',
  text_apply: 'mcp-coverage.test.ts',
  text_diff: 'mcp-coverage.test.ts',
  text_list: 'mcp-coverage.test.ts',
  everyday: 'everyday.test.ts',
  music_read: 'mcp-workflows-music.test.ts',
  music_apply: 'mcp-workflows-music.test.ts',
  image_read: 'image.test.ts',
  image_apply: 'image.test.ts',
  pdf_apply: 'pdf-apply.test.ts',
  music_check: 'mcp-workflows-music.test.ts',
  music_create: 'mcp-workflows-music.test.ts',
  music_render: 'mcp-workflows-music.test.ts',
  music_harmonize: 'mcp-workflows-music.test.ts',
  music_conform: 'mcp-workflows-music.test.ts',
  music_library_search: 'mcp-workflows-music.test.ts',
  music_library_open: 'mcp-workflows-music.test.ts',
  model3d_read: 'mcp-workflows-model3d.test.ts',
  model3d_apply: 'mcp-workflows-model3d.test.ts',
  model3d_check: 'mcp-workflows-model3d.test.ts',
  model3d_create: 'mcp-workflows-model3d.test.ts',
  model3d_library_search: 'mcp-workflows-model3d.test.ts',
  svg_read: 'svg.test.ts',
  svg_apply: 'svg.test.ts',
  svg_create: 'svg.test.ts',
  svg_asset_search: 'svg-assets.test.ts',
  svg_asset_insert: 'svg-assets.test.ts',
  audio_read: 'audio.test.ts',
  audio_apply: 'audio.test.ts',
  audio_check: 'audio.test.ts',
  audio_render: 'audio.test.ts',
  audio_pack: 'audio.test.ts',
  audio_unpack: 'audio.test.ts',
  subtitles_read: 'subtitles.test.ts',
  subtitles_apply: 'subtitles.test.ts',
  subtitles_check: 'subtitles.test.ts',
  tts: 'tts.test.ts',
  guide: 'mcp-wording.test.ts',
  deck_start: 'mcp-workflows-office.test.ts',
  deck_page: 'mcp-workflows-office.test.ts',
  deck_build: 'mcp-workflows-office.test.ts',
  deck_replace: 'mcp.test.ts',
  live_status: 'live.test.ts',
  live_connect: 'live.test.ts',
  ebook_read: 'viewers.test.ts',
  email_read: 'viewers.test.ts',
  notebook_read: 'viewers.test.ts',
  calendar_read: 'viewers.test.ts',
  archive_read: 'viewers.test.ts',
  font_read: 'viewers.test.ts',
  paged_read: 'viewers.test.ts',
  cad_read: 'viewers.test.ts',
}

/** The mirrored live tools (one per control tool of the fake app), and where each is called. */
const LIVE_COVERED: Record<string, string> = {
  live_tabs_list: 'live.test.ts',
  live_file_open: 'mcp-coverage.test.ts',
  live_document_version_history: 'mcp-coverage.test.ts',
  live_document_save: 'live.test.ts',
  live_document_save_as: 'mcp-coverage.test.ts',
  live_document_export: 'mcp-coverage.test.ts',
  live_document_mark_saved: 'mcp-coverage.test.ts',
  live_tab_inspect: 'live.test.ts',
  live_tab_execute: 'live.test.ts',
  live_tab_playback: 'mcp-coverage.test.ts',
}

/** A call through the server in a test: `call('x'`, `ok('x'` or `callTool({ name: 'x'`. */
const calledIn = (file: string, tool: string) =>
  new RegExp(`(?:\\b(?:call|ok|bad)\\(\\s*|name:\\s*)'${tool}'`).test(
    readFileSync(join(__dirname, file), 'utf8'),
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
  client = new Client({ name: 'coverage', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  disposeContext(ctx)
})

async function call(name: string, args: Record<string, unknown>, on = client) {
  const r = await on.callTool({ name, arguments: args })
  const content = r.content as { type: string; text?: string; data?: string }[]
  const text = content.find((c) => c.type === 'text')?.text ?? ''
  return { isError: r.isError === true, text, content, json: () => JSON.parse(text) }
}
async function ok(name: string, args: Record<string, unknown>, on = client) {
  const r = await call(name, args, on)
  expect(r.isError, `${name}: ${r.text.slice(0, 600)}`).toBe(false)
  return r.json()
}

const magic = (path: string, n = 4) => readFileSync(path).subarray(0, n)
const pngSize = (bytes: Buffer) => ({
  width: bytes.readUInt32BE(16),
  height: bytes.readUInt32BE(20),
})

describe('MCP coverage guard', () => {
  it('every registered tool is called through the server by a test', async () => {
    const registered = (await client.listTools()).tools.map((t) => t.name).sort()
    // the image and SVG asset libraries come with `bun run assets:fetch`: without them there
    // is no design_pictures and no svg_asset_*
    // the Beta formats' read tools only with that switch on (tests/beta-formats.test.ts)
    const expected = Object.keys(COVERED).filter(
      (t) =>
        (t !== 'design_pictures' || pictureLibrary()) &&
        (!t.startsWith('svg_asset_') || svgAssetLibrary(ctx.env)) &&
        (FEATURE_BETA_FORMATS || !['paged_read', 'cad_read'].includes(t)),
    )
    expect(registered).toEqual(expected.sort())
    for (const [tool, file] of Object.entries(COVERED))
      expect(calledIn(file, tool), `${tool} is not called in ${file}`).toBe(true)
  })

  it('every live tool, static or mirrored, is called through the server by a test', () => {
    expect(Object.keys(COVERED).filter((t) => t.startsWith('live_'))).toEqual([
      ...LIVE_STATIC_TOOLS,
    ])
    expect(Object.keys(LIVE_COVERED).sort()).toEqual(FAKE_TOOLS.map((t) => `live_${t.name}`).sort())
    // the tools live.ts handles itself (paths instead of bytes) are among them
    const own = readFileSync(join(__dirname, '../src/mcp/live.ts'), 'utf8')
    for (const [, name] of own.matchAll(/case '([a-z_]+)':/g))
      expect(Object.keys(LIVE_COVERED), name).toContain(`live_${name}`)
    for (const [tool, file] of Object.entries(LIVE_COVERED))
      expect(calledIn(file, tool), `${tool} is not called in ${file}`).toBe(true)
  })
})

describe('tools first covered here', () => {
  it('merge fills placeholders, reports unused keys and refuses a missing key under strict', async () => {
    const template = join(dir, 'letter.docx')
    await ok('create_docx', { markdown: 'Dear {{name}},\n\nYou owe {{amount}}.', out: template })
    const out = join(dir, 'letter-ada.docx')
    const merged = await ok('merge', {
      file: template,
      data: { name: 'Ada', amount: 12, extra: 'x' },
      out,
    })
    expect(merged.detail).toMatchObject({
      used_keys: expect.arrayContaining(['name', 'amount']),
      unused_keys: ['extra'],
      unresolved_placeholders: [],
    })
    const text = JSON.stringify((await ok('docs_read', { file: out, full: true })).detail.items)
    expect(text).toContain('Dear Ada,')
    expect(text).toContain('You owe 12.')

    const strict = await call('merge', {
      file: template,
      data: { name: 'Ada' },
      out: join(dir, 'strict.docx'),
      on_missing: 'error',
    })
    expect(strict.isError).toBe(true)
    expect(strict.text).toContain('amount')
  })

  it('inspect lists hidden data and clean removes the chosen categories', async () => {
    const source = join(dir, 'hidden.pptx')
    copyFileSync(join(__dirname, '../../ooxml-repair/tests/fixtures/hidden-data.pptx'), source)
    const ids = async (file: string) =>
      (await ok('inspect', { file })).detail.categories.map((c: { id: string }) => c.id)
    expect(await ids(source)).toContain('hidden-slides')
    const out = join(dir, 'hidden-clean.pptx')
    const cleaned = await ok('clean', { file: source, remove: 'hidden-slides,defaults', out })
    expect(cleaned.detail.removed).toEqual(['properties', 'hidden-slides', 'picture-metadata'])
    expect(await ids(out)).not.toContain('hidden-slides')
    expect((await call('clean', { file: source, remove: 'nope' })).isError).toBe(true)
  })

  it('convert takes files and an out folder: one file at a time, a file with no route skipped', async () => {
    writeFileSync(join(dir, 'batch-a.md'), '# A\n')
    writeFileSync(join(dir, 'batch-b.txt'), 'no route')
    const out = join(dir, 'batch')
    const batch = await call('convert', {
      files: [join(dir, 'batch-*.md'), join(dir, 'batch-b.txt')],
      to: 'html',
      out,
    })
    // a skipped file makes the batch partial: the envelope first, then its summary
    expect(batch.isError, batch.text).toBe(false)
    expect(batch.content[1]!.text).toMatch(/^partial: converted 1 file/)
    const r = batch.json()
    expect(r.status).toBe('partial')
    expect(r.detail.converted).toEqual([
      { input: join(dir, 'batch-a.md'), output: join(out, 'batch-a.html') },
    ])
    expect(r.detail.skipped).toEqual([
      expect.objectContaining({ message: 'cannot convert .txt to .html', code: 'unsupported' }),
    ])
    // nothing converted: the refusal
    const none = await call('convert', { files: [join(dir, 'batch-b.txt')], to: 'html', out })
    expect(none.isError).toBe(true)
  }, 120_000)

  it('slides_check checks an outline and a page; slides_replace rebuilds one slide', async () => {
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
    await ok('deck_start', {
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
    const page = (title: string, type: string, layout: string, y: number) => ({
      title,
      type,
      layout,
      elements: [text(title, y)],
    })
    await ok('deck_page', {
      dir: deck,
      index: 0,
      page: page('Less waste, more bread', 'cover', 'cover_typography_hero', 200),
    })
    await ok('deck_page', {
      dir: deck,
      index: 1,
      page: page('Thank you', 'closing', 'closing_cta', 300),
    })
    const built = await ok('deck_build', { dir: deck })
    const pptx = built.output_path as string

    const outline = await ok('slides_check', { file: join(deck, 'outline.json') })
    expect(outline.detail).toMatchObject({ kind: 'outline' })
    const one = await ok('slides_check', { file: join(deck, 'pages', '02.json') })
    expect(one.detail).toMatchObject({ kind: 'page' })
    const broken = join(deck, 'broken.json')
    writeFileSync(broken, '{"pages": 3}')
    const bad = await call('slides_check', { file: broken })
    expect(bad.isError).toBe(true)

    // a new closing page from a spec file on disk
    const before = (await ok('slides_read', { file: pptx })).detail.pages
    const spec = join(deck, 'closing-2.json')
    writeFileSync(
      spec,
      JSON.stringify(
        {
          ...page('Thank you', 'closing', 'closing_cta', 320),
          elements: [text('Thank you, bakers', 320)],
        },
        null,
        2,
      ),
    )
    const replaced = await ok('slides_replace', {
      file: pptx,
      slide: 1,
      spec_file: spec,
      outline_file: join(deck, 'outline.json'),
      force: true,
    })
    const after = (await ok('slides_read', { file: pptx })).detail.pages
    expect(after).toHaveLength(2)
    expect(after[0].id).toBe(before[0].id)
    expect(after[1].id).toBe(replaced.detail.id)
    expect(JSON.stringify(after[1])).toContain('Thank you, bakers')
    const out = await call('slides_replace', { file: pptx, slide: 9, spec_file: spec, force: true })
    expect(out.isError).toBe(true)
  }, 60_000)

  it('text_read numbers the lines; text_apply edits them atomically; text_diff diffs; text_list lists', async () => {
    const file = join(dir, 'notes.txt')
    writeFileSync(file, 'alpha\r\nbeta\r\ngamma\r\n')
    const read = await ok('text_read', { file })
    expect(read.detail).toMatchObject({ eol: 'crlf' })
    expect(JSON.stringify(read.detail)).toContain('beta')
    await ok('text_apply', {
      file,
      ops: [
        { op: 'replaceText', find: 'beta', replace: 'BETA' },
        { op: 'insert', line: 1, text: 'start' },
      ],
    })
    expect(readFileSync(file, 'utf8')).toBe('start\r\nalpha\r\nBETA\r\ngamma\r\n')
    const ranged = await ok('text_read', { file, range: '2-3' })
    expect(JSON.stringify(ranged.detail)).toContain('BETA')
    expect(JSON.stringify(ranged.detail)).not.toContain('gamma')
    const older = join(dir, 'older.txt')
    writeFileSync(older, 'alpha\nbeta\n')
    const diff = await ok('text_diff', { file, from: older })
    expect(diff.detail).toMatchObject({ changed: true })
    expect(diff.detail.diff).toContain('-beta\n+BETA\n')
    const project = join(dir, 'project')
    mkdirSync(join(project, 'src'), { recursive: true })
    writeFileSync(join(project, 'src', 'main.ts'), 'main')
    const listed = await ok('text_list', { folder: project, path: 'src' })
    expect(listed.detail).toMatchObject({ entries: [{ path: 'src/main.ts', kind: 'file' }] })
  })
})

describe('op-batch tools refuse a bad op through MCP and write nothing', () => {
  interface Case {
    tool: string
    setup: () => Promise<string>
    unknown: Record<string, unknown>
    unknownGuess: string
    misspelt: Record<string, unknown>
    misspeltGuess: string
  }
  const cases: Case[] = [
    {
      tool: 'docs_apply',
      setup: async () => {
        const f = join(dir, 'bad.docx')
        copyFileSync(DOCX, f)
        return f
      },
      unknown: { op: 'findReplac', find: 'a', replace: 'b' },
      unknownGuess: 'findReplace',
      misspelt: { op: 'setWatermark', text: 'DRAFT', colour: 'red' },
      misspeltGuess: 'color',
    },
    {
      tool: 'sheet_apply',
      setup: async () => {
        const f = join(dir, 'bad.xlsx')
        await ok('create_xlsx', { data: [['a', 1]], out: f })
        return f
      },
      unknown: { op: 'format_rang', range: 'A1', format: { bold: true } },
      unknownGuess: 'formatRange',
      misspelt: { op: 'formatRange', range: 'A1', format: { fontColour: '#FF0000' } },
      misspeltGuess: 'fontColor',
    },
    {
      tool: 'slides_apply',
      setup: async () => {
        const f = join(dir, 'bad.pptx')
        await ok('create_pptx', {
          ops: [
            {
              op: 'addElement',
              target: { slide: 0 },
              kind: 'textbox',
              offset: { x: 914400, y: 914400, cx: 3657600, cy: 914400 },
              paragraphs: [{ runs: [{ text: 'Hello' }] }],
            },
          ],
          out: f,
        })
        return f
      },
      unknown: { op: 'setTxt', target: { slide: 0 }, paragraphs: [] },
      unknownGuess: 'setText',
      misspelt: { op: 'setTransition', target: { slide: 0 }, kindd: 'fade' },
      misspeltGuess: 'kind',
    },
    {
      tool: 'design_apply',
      setup: async () => {
        const f = join(dir, 'bad.glad')
        await ok('design_create', { blank: '800x600', kind: 'design', out: f })
        return f
      },
      unknown: { op: 'setFil', page: 0, fill: '#000000' },
      unknownGuess: 'setFill',
      misspelt: { op: 'setBackground', page: 0, fil: '#000000' },
      misspeltGuess: 'fill',
    },
    {
      tool: 'text_apply',
      setup: async () => {
        const f = join(dir, 'bad.txt')
        writeFileSync(f, 'one\ntwo\n')
        return f
      },
      unknown: { op: 'replaceTxt', find: 'one', replace: 'x' },
      unknownGuess: 'replaceText',
      misspelt: { op: 'replaceText', find: 'one', replac: 'x' },
      misspeltGuess: 'replace',
    },
    {
      tool: 'music_apply',
      setup: async () => {
        const f = join(dir, 'bad.gladmusic')
        await ok('music_create', { out: f, title: 'Bad', chords: 'C G' })
        return f
      },
      unknown: { op: 'set_chrd', section: 'a', bar: 1, beat: 1, symbol: 'F' },
      unknownGuess: 'setChord',
      misspelt: { op: 'setChord', section: 'a', bar: 1, beat: 1, symbl: 'F' },
      misspeltGuess: 'symbol',
    },
    {
      tool: 'svg_apply',
      setup: async () => {
        const f = join(dir, 'bad.svg')
        await ok('svg_create', { out: f, width: 200, height: 100 })
        return f
      },
      unknown: { op: 'addRec', x: 0, y: 0, width: 10, height: 10 },
      unknownGuess: 'addRect',
      misspelt: { op: 'addRect', x: 0, y: 0, width: 10, heigth: 10 },
      misspeltGuess: 'height',
    },
  ]

  it.each(cases)('$tool', async (c) => {
    const file = await c.setup()
    const original = readFileSync(file)
    for (const [op, guess] of [
      [c.unknown, c.unknownGuess],
      [c.misspelt, c.misspeltGuess],
    ] as const) {
      // a good op first, so the bad one is index 1 and nothing of the batch lands
      const r = await call(c.tool, { file, ops: [goodOp(c.tool), op] })
      const where = `${c.tool} ${JSON.stringify(op)}: ${r.text.slice(0, 800)}`
      expect(r.isError, where).toBe(true)
      expect(r.text, where).not.toContain('Input validation error')
      const failure = r.json().detail?.failures?.[0]
      expect(failure, where).toMatchObject({ index: 1, op: op.op })
      expect(failure.code, where).toBeTruthy()
      expect(failure.message, where).toBeTruthy()
      expect(
        `${failure.did_you_mean ?? ''} ${failure.usage ?? ''} ${failure.message ?? ''}`,
        where,
      ).toContain(guess)
      expect(readFileSync(file).equals(original), `${c.tool} wrote the file`).toBe(true)
    }
  })

  it('create_pptx refuses a bad op and writes no deck', async () => {
    const out = join(dir, 'never.pptx')
    for (const [op, guess] of [
      [{ op: 'setTxt', target: { slide: 0 }, paragraphs: [] }, 'setText'],
      [{ op: 'setTransition', target: { slide: 0 }, kindd: 'fade' }, 'kind'],
    ] as const) {
      const r = await call('create_pptx', { ops: [goodOp('slides_apply'), op], out })
      expect(r.isError, r.text).toBe(true)
      const failure = r.json().detail.failures[0]
      expect(failure).toMatchObject({ index: 1, op: op.op })
      expect(`${failure.did_you_mean ?? ''} ${failure.usage ?? ''} ${failure.message}`).toContain(
        guess,
      )
      expect(existsSync(out)).toBe(false)
    }
  })

  function goodOp(tool: string): Record<string, unknown> {
    switch (tool) {
      case 'docs_apply':
        return { op: 'setWatermark', text: 'DRAFT' }
      case 'sheet_apply':
        return { op: 'formatRange', range: 'A1', format: { bold: true } }
      case 'slides_apply':
        return { op: 'setTransition', target: { slide: 0 }, kind: 'fade' }
      case 'design_apply':
        return { op: 'setBackground', page: 0, fill: '#FFFFFF' }
      case 'text_apply':
        return { op: 'replaceText', find: 'two', replace: 'TWO' }
      case 'svg_apply':
        return { op: 'addEllipse', cx: 50, cy: 50, rx: 10, ry: 10 }
      default:
        return { op: 'setChord', section: 'a', bar: 1, beat: 1, symbol: 'Am' }
    }
  }
})

describe('render outputs through MCP', () => {
  it('render a PDF: one PNG per page at the page size', async () => {
    const pdf = writeMinimalPdf(join(dir, 'two-pages.pdf'), ['one', 'two'])
    const shots = join(dir, 'pdf-shots')
    const r = await call('render', { file: pdf, out: shots, rulers: false })
    expect(r.isError, r.text).toBe(false)
    const files = r.json().detail.files as { path: string; width: number; height: number }[]
    expect(files).toHaveLength(2)
    for (const f of files) {
      expect([...magic(f.path)]).toEqual([0x89, 0x50, 0x4e, 0x47])
      expect(pngSize(readFileSync(f.path))).toEqual({ width: 612, height: 792 })
      expect(f).toMatchObject({ width: 612, height: 792 })
    }
    expect(r.content.filter((c) => c.type === 'image')).toHaveLength(2)
    const missing = await call('render', { file: join(dir, 'none.pdf'), out: shots })
    expect(missing.isError).toBe(true)
  })

  const browser = !!findBrowser()

  it.runIf(browser)(
    'render a deck and a design in the local browser',
    async () => {
      const pptx = join(dir, 'one.pptx')
      await ok('create_pptx', {
        ops: [
          {
            op: 'addElement',
            target: { slide: 0 },
            kind: 'textbox',
            offset: { x: 914400, y: 914400, cx: 3657600, cy: 914400 },
            paragraphs: [{ runs: [{ text: 'Hello' }] }],
          },
        ],
        out: pptx,
      })
      const deck = await call('render', { file: pptx, out: join(dir, 'deck-shots'), rulers: false })
      expect(deck.isError, deck.text).toBe(false)
      const slides = deck.json().detail.files as { path: string; width: number; height: number }[]
      expect(slides).toHaveLength(1)
      const png = readFileSync(slides[0]!.path)
      expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
      const size = pngSize(png)
      expect(size).toEqual({ width: slides[0]!.width, height: slides[0]!.height })
      expect(size.width / size.height).toBeCloseTo(16 / 9, 1)

      const glad = join(dir, 'poster.glad')
      await ok('design_create', { blank: '800x600', kind: 'design', out: glad })
      const design = await call('render', {
        file: glad,
        out: join(dir, 'glad-shots'),
        rulers: false,
      })
      expect(design.isError, design.text).toBe(false)
      const pages = design.json().detail.files as { path: string; width: number; height: number }[]
      expect(pages).toHaveLength(1)
      const page = readFileSync(pages[0]!.path)
      expect(pngSize(page).width / pngSize(page).height).toBeCloseTo(800 / 600, 2)
    },
    90_000,
  )

  it('music_render writes WAV, MP3, FLAC, PDF, SVG and PNG with their own headers', async () => {
    const song = join(dir, 'render.gladmusic')
    await ok('music_create', { out: song, title: 'Render', bpm: 120, chords: 'C G' })
    const out = (ext: string) => join(dir, `render.${ext}`)

    // 2 s of 44.1 kHz stereo 16-bit: the data chunk says how long it is
    const wav = await ok('music_render', { file: song, out: out('wav'), end: 2 })
    const w = readFileSync(out('wav'))
    expect(w.subarray(0, 4).toString()).toBe('RIFF')
    expect(w.subarray(8, 12).toString()).toBe('WAVE')
    const byteRate = w.readUInt32LE(28)
    const data = w.indexOf('data')
    expect(w.readUInt32LE(data + 4) / byteRate).toBeCloseTo(wav.detail.seconds, 1)
    expect(wav.detail.seconds).toBeCloseTo(2, 0)
    expect(wav.detail.silent).toBe(false)

    await ok('music_render', { file: song, out: out('mp3'), end: 2 })
    const m = readFileSync(out('mp3'))
    expect(
      m.subarray(0, 3).toString() === 'ID3' || (m[0] === 0xff && (m[1]! & 0xe0) === 0xe0),
    ).toBe(true)
    expect(m.length).toBeGreaterThan(1000)

    await ok('music_render', { file: song, out: out('flac'), end: 2 })
    const f = readFileSync(out('flac'))
    expect(f.subarray(0, 4).toString()).toBe('fLaC')
    // STREAMINFO: sample rate (20 bits) and total samples (36 bits)
    const rate = (f.readUInt32BE(18) >>> 12) & 0xfffff
    const total = (f[21]! & 0x0f) * 2 ** 32 + f.readUInt32BE(22)
    expect(total / rate).toBeCloseTo(2, 0)

    const pdf = await ok('music_render', { file: song, out: out('pdf') })
    expect(magic(out('pdf')).toString()).toBe('%PDF')
    expect(pdf.detail.pages).toBe(1)

    await ok('music_render', { file: song, out: out('svg') })
    const svg = readFileSync(out('svg'), 'utf8')
    expect(svg).toMatch(/^(<\?xml[^>]*>\s*)?<svg/)
    expect(svg).toContain('vf-clef')

    if (!browser) {
      const png = await call('music_render', { file: song, out: out('png') })
      expect(png.isError).toBe(true)
      expect(png.text).toMatch(/Chrome, Chromium or Edge/)
      return
    }
    await ok('music_render', { file: song, out: out('png') })
    const png = readFileSync(out('png'))
    expect([...png.subarray(0, 4)]).toEqual([0x89, 0x50, 0x4e, 0x47])
    const decoded = PNG.sync.read(png)
    expect(decoded.width).toBeGreaterThan(200)
    expect(decoded.height).toBeGreaterThan(100)
  }, 90_000)
})

describe('live tools over MCP', () => {
  async function liveClient(env: NodeJS.ProcessEnv) {
    const live = createContext({ cwd: env.GLADOFFICE_HOME!, env, log: () => {} })
    const server = await createMcpServer(live)
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const c = new Client({ name: 'claude-code', version: '9' })
    await c.connect(b)
    return {
      client: c,
      close: async () => {
        await c.close()
        disposeContext(live)
      },
    }
  }

  it('live_status and live_connect say clearly that no app is running', async () => {
    const { client: c, close } = await liveClient(liveEnv(shortHome()))
    try {
      const pages = await call('live_status', {}, c)
      expect(pages.isError, pages.text).toBe(false)
      expect(pages.json()).toMatchObject({ endpoints: [], connected: null })
      const connect = await call('live_connect', {}, c)
      expect(connect.isError).toBe(true)
      expect(connect.text).toMatch(/no GladOffice app|not running|no app/i)
      // nothing was mirrored
      const names = (await c.listTools()).tools.map((t) => t.name)
      expect(names.filter((n) => n.startsWith('live_')).sort()).toEqual(
        [...LIVE_STATIC_TOOLS].sort(),
      )
    } finally {
      await close()
    }
  })

  it('live_file_open, live_document_save_as, live_document_export and a plain control tool', async () => {
    const app = await startFakeApp()
    const { client: c, close } = await liveClient(app.env)
    try {
      await ok('live_connect', {}, c)
      const home = app.env.GLADOFFICE_HOME!
      const src = join(home, 'In.docx')
      copyFileSync(DOCX, src)
      const opened = await ok('live_file_open', { path: src }, c)
      expect(opened).toMatchObject({ tabId: 't2', title: 'In.docx' })
      const sent = app.calls.find((x) => x.tool === 'file_open')!.input
      expect(Buffer.from(sent.bytesBase64 as string, 'base64')).toEqual(readFileSync(DOCX))
      const both = await call('live_file_open', { path: src, recentId: 'r1' }, c)
      expect(both.isError).toBe(true)
      expect(both.text).toContain('either path or recentId')

      const version = { tabId: 't1', versionId: 'v1' }
      await ok('live_document_version_history', version, c)
      expect(app.calls.at(-1)).toEqual({ tool: 'document_version_history', input: version })

      const odt = join(home, 'Report.odt')
      await ok('live_document_save_as', { path: odt, format: 'odt' }, c)
      expect(readFileSync(odt).subarray(0, 2).toString()).toBe('PK')

      const formats = await ok('live_document_export', {}, c)
      expect(JSON.stringify(formats)).toContain('pdf')
      const pdf = join(home, 'Report.pdf')
      await ok('live_document_export', { format: 'pdf', path: pdf }, c)
      expect(readFileSync(pdf).toString()).toBe('%PDF')

      const marked = await ok(
        'live_document_mark_saved',
        { tabId: 't1', name: 'Report.docx', revision: 'rev-1' },
        c,
      )
      expect(marked).toMatchObject({ saved: true, dirty: false })
      const stale = await call(
        'live_document_mark_saved',
        { tabId: 't1', name: 'Report.docx', revision: 'old' },
        c,
      )
      expect(stale.isError).toBe(true)
      expect(stale.json()).toEqual({
        status: 'error',
        tool: 'live_document_mark_saved',
        code: 'live_refused',
        exit_code: 1,
        message: 'Not the latest revision.',
        detail: { app_code: 'stale' },
      })
    } finally {
      await close()
      await app.close()
    }
  })

  it("live_tab_playback forwards a seek in seconds to the app's tab_playback", async () => {
    // docs/spec/shell.md, Playback control on the tab: the AI does what the tab's speaker does
    const app = await startFakeApp()
    const { client: c, close } = await liveClient(app.env)
    try {
      await ok('live_connect', {}, c)
      const seek = { tabId: 'B', action: 'seek', position: 7.5 }
      expect(await ok('live_tab_playback', seek, c)).toEqual({ tool: 'tab_playback', input: seek })
      expect(app.calls.at(-1)).toEqual({ tool: 'tab_playback', input: seek })
      // the app's refusal comes back in the error envelope
      app.answer = () => ({
        ok: false,
        code: 'unsupported',
        message: 'Nothing in this tab plays that can be controlled; see tabs_list playback.',
      })
      const refused = await call('live_tab_playback', { tabId: 'B', action: 'pause' }, c)
      expect(refused.isError).toBe(true)
      expect(refused.json()).toMatchObject({
        tool: 'live_tab_playback',
        detail: { app_code: 'unsupported' },
      })
    } finally {
      await close()
      await app.close()
    }
  })
})
