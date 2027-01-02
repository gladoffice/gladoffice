// SPDX-License-Identifier: Apache-2.0
// Every command from the packed package in an empty folder, away from the checkout
// (docs/spec/architecture.md, The gladoffice npm package): a file left out of the package fails
// the command that reads it. GLADOFFICE_PACKED names an installed `gladoffice` package to try
// instead of packing this checkout's.
import { spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { findBrowser } from '../src/formats/diagrams'
import { RARE_HAN } from '../src/rare-han-pin'
import { tempDir, writeMinimalPdf } from './helpers'

const CLI = resolve(__dirname, '..')
const REPO = resolve(CLI, '../..')
const require = createRequire(import.meta.url)

/** an installed package in an empty folder: the tarball's files with jsdom beside them */
function install(): string {
  const root = tempDir()
  const npm = (args: string[]) =>
    spawnSync('npm', args, { cwd: CLI, encoding: 'utf8', shell: process.platform === 'win32' })
  // tests/build-once.ts built dist/; prepack would build it again
  const packed = npm(['pack', '--ignore-scripts', '--pack-destination', root])
  expect(packed.status, packed.stderr).toBe(0)
  const modules = join(root, 'node_modules')
  mkdirSync(modules)
  const tarball = readdirSync(root).find((name) => name.endsWith('.tgz'))!
  // a relative name: GNU tar takes the C: of a Windows path for a host
  const unpacked = spawnSync('tar', ['-xzf', `../${tarball}`], { cwd: modules, encoding: 'utf8' })
  expect(unpacked.status, unpacked.stderr).toBe(0)
  symlinkSync(
    dirname(require.resolve('jsdom/package.json')),
    join(modules, 'jsdom'),
    process.platform === 'win32' ? 'junction' : 'dir',
  )
  return join(modules, 'package')
}

let bin: string
let dir: string
let env: NodeJS.ProcessEnv

interface Answer {
  code: number | null
  out: string
  json: any
}

function gladoffice(...args: string[]): Answer {
  const r = spawnSync(process.execPath, [bin, ...args], {
    cwd: dir,
    env,
    encoding: 'utf8',
    input: '',
    maxBuffer: 64 * 1024 * 1024,
  })
  const last = r.stdout.trim().split('\n').at(-1) ?? ''
  return {
    code: r.status,
    out: r.stdout + r.stderr,
    json: last.startsWith('{') ? JSON.parse(last) : undefined,
  }
}

/** runs a command that must succeed, its ops (if any) in a file */
function ok(line: string, ops?: unknown): Answer {
  const args = line.split(' ')
  if (ops !== undefined) {
    writeFileSync(join(dir, 'ops.json'), JSON.stringify(ops))
    args.push('--ops', 'ops.json')
  }
  tried.add(args[0]!)
  const r = gladoffice(...args, '--json')
  expect(r.code, `${line}\n${r.out.slice(-3000)}`).toBe(0)
  return r
}

const tried = new Set<string>()
/** not run here: they need the app, an account, a site or files no package carries */
const ELSEWHERE = [
  'live',
  'bridge-host',
  'login',
  'logout',
  'publish',
  'content',
  'verify-site',
  'transcribe',
  'model3d',
  'tts',
  'translate',
]

const put = (name: string, text: string | Uint8Array) => writeFileSync(join(dir, name), text)
const size = (name: string) => readFileSync(join(dir, name)).length

beforeAll(() => {
  const given = process.env.GLADOFFICE_PACKED
  const installed = given ? resolve(given) : install()
  bin = join(installed, 'bin', 'gladoffice')
  dir = tempDir()
  env = {
    ...process.env,
    // `setup` writes agents' and browsers' settings: nothing of the real home (startup.test.ts)
    HOME: dir,
    USERPROFILE: dir,
    GLADOFFICE_HOME: dir,
    XDG_CONFIG_HOME: join(dir, '.config'),
    XDG_CACHE_HOME: join(dir, '.cache'),
    CLAUDE_CONFIG_DIR: '',
    CODEX_HOME: '',
    LOCALAPPDATA: join(dir, 'AppData', 'Local'),
    APPDATA: join(dir, 'AppData', 'Roaming'),
    GLADOFFICE_CACHE_DIR: join(dir, 'cache'),
    GLADOFFICE_CONFIG_DIR: join(dir, 'config'),
    GLADOFFICE_AUDIT_LOG: 'off',
    GLADOFFICE_LIBRARY_SITE: 'off',
    GLADOFFICE_TESSDATA_DIR: join(REPO, 'apps/pdf/assets/tessdata'),
    // an installed package is tried with its native part, if it has one
    ...(process.env.GLADOFFICE_PACKED ? {} : { GLADOFFICE_WASM_ONLY: '1' }),
  }
  for (const key of Object.keys(env))
    if (
      /^GLADOFFICE_(FONTS_DIR|TTS_DIR|STT_DIR|.*_LIBRARY|.*_WASM|STYLEPICK_DATA|GEO_DIR)$/.test(key)
    )
      delete env[key]
  copyFileSync(join(__dirname, 'fixtures/ocr/words.jpg'), join(dir, 'words.jpg'))
  copyFileSync(
    join(REPO, 'packages/pdf2docx/ocr-helper/fixtures/smoke-en.png'),
    join(dir, 'picture.png'),
  )
}, 300_000)

describe('every command from the packed package', { timeout: 600_000 }, () => {
  it('Word, Excel and PowerPoint files', () => {
    put('r.md', '# Report\n\nFirst {{name}}.\n\n$$x^2$$\n\n| a | b |\n|---|---|\n| 1 | 2 |\n')
    ok('create --type docx --from r.md --out r.docx')
    ok('docs apply r.docx', [
      { op: 'insert_content', afterBlockIndex: 0, html: '<p>Inserted.</p>' },
    ])
    expect(ok('docs read r.docx').out).toContain('Inserted.')
    ok('docs check r.docx')
    ok('inspect r.docx')
    ok('clean r.docx --remove defaults --out clean.docx')
    put('data.json', '{"name":"Ada"}')
    ok('merge r.docx --data data.json --out merged.docx')
    ok('convert r.docx --to gladdoc --out r.gladdoc')
    ok('gladdoc check r.gladdoc')
    for (const to of ['md', 'html', 'txt', 'epub'])
      ok(`convert r.docx --to ${to} --out r-docx.${to}`)
    ok('ebook read r-docx.epub')

    put('t.json', '[["item","qty"],["Apple",2],["Total","=SUM(B2:B2)"]]')
    ok('create --type xlsx --from t.json --out b.xlsx')
    ok('sheet apply b.xlsx', [{ op: 'setCell', address: 'B3', value: '=B2*21' }])
    expect(ok('sheet read b.xlsx').json.detail.rows[2][1]).toBe(42)
    ok('sheet check b.xlsx')
    ok('convert b.xlsx --to gladsheet --out b.gladsheet')
    ok('gladsheet check b.gladsheet')
    ok('convert b.xlsx --to csv --out b.csv')

    const box = {
      op: 'addElement',
      target: { slide: 0 },
      kind: 'textbox',
      offset: { x: 914400, y: 914400, cx: 5486400, cy: 914400 },
      paragraphs: [{ runs: [{ text: 'Hello deck' }] }],
    }
    ok('create --type pptx --out deck.pptx', [box])
    ok('slides apply deck.pptx', [{ ...box, kind: 'textbox' }])
    expect(ok('slides read deck.pptx').out).toContain('Hello deck')
    ok('slides audit deck.pptx')
    ok('convert deck.pptx --to glad --out deck.glad')
    ok('info deck.pptx')
    ok('export deck.pptx')
  })

  it('designs, drawings and the 3D library', () => {
    ok('design create --blank 400x300 --name Packed --style woodcut --out d.glad')
    ok('design apply d.glad', [
      { op: 'addElement', page: 0, element: { type: 'text', id: 't', text: 'Hi', x: 20, y: 20 } },
    ])
    ok('design read d.glad')
    ok('design check d.glad')
    ok('design unpack d.glad folder')
    ok('design pack folder packed.glad')
    ok('convert d.glad --to pptx --out d.pptx')

    ok('svg create --out s.svg --width 300 --height 200')
    const png = readFileSync(join(dir, 'picture.png')).toString('base64')
    put(
      'traced.svg',
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100"><image id="photo" width="200" height="100" href="data:image/png;base64,${png}"/></svg>`,
    )
    ok('svg apply traced.svg --out traced-out.svg', [
      { op: 'traceImage', image: 'photo', preset: 'flat' },
    ])
    ok('svg apply s.svg', [
      { op: 'addShape', shapeId: 'star', x: 10, y: 10, width: 80, height: 80, fill: '#cc3300' },
      { op: 'addText', text: 'Ink', x: 20, y: 150 },
    ])
    ok('svg read s.svg')
    ok('svg export s.svg --format pdf --out s.pdf')
    ok('svg export s.svg --format optimized --out s-small.svg')
    ok('svg export s.svg --format lottie --out s.json')
  })

  it('music and sound', () => {
    ok('music create --out song.gladmusic --title Packed --chords C|Am|F|G')
    ok('music read song.gladmusic')
    ok('music check song.gladmusic')
    for (const to of ['wav', 'mp3', 'flac', 'pdf', 'svg'])
      ok(`music render song.gladmusic --format ${to} --out song.${to}`)
    ok('audio read song.wav')
    ok('audio apply song.wav --out faded.flac', [{ op: 'fadeIn', from: 0, to: 0.5 }])
    ok('audio check faded.flac')
    ok('audio render faded.flac --out faded.mp3')
    put('cues.srt', '1\n00:00:00,000 --> 00:00:01,000\nHello\n')
    ok('subtitles read cues.srt')
  })

  it('pictures: the AVIF encoder, the cut-out model, the text op and recognition', () => {
    ok('image read picture.png')
    ok('image apply picture.png --out small.avif', [{ op: 'imageSize', width: 120 }])
    expect(size('small.avif')).toBeGreaterThan(100)
    ok('image apply picture.png --out cut.png', [{ op: 'selectSubject' }, { op: 'selectNone' }])
    ok('image apply picture.png --out text.png', [
      { op: 'text', text: 'Hello 你好', x: 20, y: 40, size: 24, color: '#ff0000' },
    ])
    expect(ok('image read words.jpg --ocr').json.detail.text).toMatch(/Harbour/)
  })

  it('PDF files, with the font for rare Chinese characters kept and, downloads off, missing', () => {
    writeMinimalPdf(join(dir, 'p.pdf'), ['One page', 'Two pages'])
    ok('pdf read p.pdf')
    const marked = ok('pdf apply p.pdf --out marked.pdf', [
      { op: 'pdf_watermark_add', text: 'Ελλάδα 内部资料' },
    ])
    expect(marked.out).not.toContain('downloading')
    for (const to of ['docx', 'pptx', 'txt']) ok(`convert p.pdf --to ${to} --out p-pdf.${to}`)
    ok('render p.pdf --out pages')
    ok('inspect p.pdf')

    const boxes = ok('pdf apply p.pdf --out boxes.pdf', [
      { op: 'pdf_watermark_add', text: '\u{20000}\u{2A6D6}' },
    ])
    expect(boxes.out).toContain('font_missing')
    expect(boxes.out).toContain('Rare Han')

    // the copy a first use keeps (tests/rare-han.test.ts)
    const font = join(REPO, 'apps/pdf/assets/fonts/RareHan.ttf.gz')
    expect(RARE_HAN.path).toMatch(/RareHan/)
    mkdirSync(join(dir, 'cache/fonts'), { recursive: true })
    copyFileSync(font, join(dir, 'cache/fonts/RareHan.ttf.gz'))
    const rare = ok('pdf apply p.pdf --out rare.pdf', [
      { op: 'pdf_watermark_add', text: '\u{20000}\u{2A6D6}' },
    ])
    expect(rare.out).not.toContain('downloading')
    expect(rare.out).not.toContain('font_missing')
    expect(size('rare.pdf')).toBeGreaterThan(size('p.pdf'))
  })

  it('texts, guides, viewers and the agent setup', () => {
    put('n.txt', 'alpha\nbeta\n')
    ok('text apply n.txt', [{ op: 'replaceLines', from: 2, to: 2, text: 'BETA' }])
    ok('text read n.txt')
    for (const line of [
      'guide',
      'guide docs',
      'guide search 水印',
      'guide style woodcut',
      'guide style woodcut --prompt',
      'guide export',
    ])
      ok(line)
    put('m.eml', 'From: a@example.com\nTo: b@example.com\nSubject: Hi\n\nHello\n')
    ok('email read m.eml')
    put(
      'c.ics',
      'BEGIN:VCALENDAR\nBEGIN:VEVENT\nSUMMARY:Tea\nDTSTART:20270101T100000Z\nEND:VEVENT\nEND:VCALENDAR\n',
    )
    ok('calendar read c.ics')
    put(
      'n.ipynb',
      '{"cells":[{"cell_type":"markdown","metadata":{},"source":["Hi"]}],"metadata":{},"nbformat":4,"nbformat_minor":5}',
    )
    ok('notebook read n.ipynb')
    copyFileSync(join(dir, 'r.docx'), join(dir, 'r.zip'))
    ok('archive read r.zip')
    copyFileSync(join(REPO, 'apps/pdf/assets/fonts/NotoSans-Regular.ttf'), join(dir, 'f.ttf'))
    ok('font read f.ttf')
    ok('skill path')
    ok('skill list')
    ok('setup')
    ok('setup --remove')
  })

  it('everyday: a sum, the holidays and a QR code read back, all from the package', () => {
    expect(ok('everyday calc --expression 0.1+0.2').out).toContain('0.3')
    expect(ok('everyday holidays --country DE --year 2027').out).toContain('2027-10-03')
    ok('everyday qr_make --text https://example.com --out qr.png')
    expect(ok('everyday qr_read --file qr.png').out).toContain('https://example.com')
  })

  it('the MCP server lists its tools and answers a call', async () => {
    tried.add('mcp')
    const client = new Client({ name: 'packed', version: '1' })
    await client.connect(
      new StdioClientTransport({
        command: process.execPath,
        args: [bin, 'mcp'],
        cwd: dir,
        env: env as Record<string, string>,
      }),
    )
    try {
      const { tools } = await client.listTools()
      expect(tools.map((tool) => tool.name)).toContain('design_apply')
      const read = await client.callTool({
        name: 'sheet_read',
        arguments: { file: join(dir, 'b.xlsx') },
      })
      expect(JSON.stringify(read)).toContain('Apple')
    } finally {
      await client.close()
    }
  })

  it.skipIf(!findBrowser())('what a local browser draws with the package’s pages', () => {
    put('flow.md', '# Flow\n\n```mermaid\ngraph TD; A-->B\n```\n')
    const flow = ok('create --type docx --from flow.md --out flow.docx')
    expect(flow.out).not.toContain('diagrams_kept_as_code')
    for (const [file, name] of [
      ['r.docx', 'docx'],
      ['b.xlsx', 'xlsx'],
      ['d.glad', 'glad'],
      ['deck.pptx', 'pptx'],
    ]) {
      ok(`render ${file} --out drawn-${name}`)
      ok(`convert ${file} --to pdf --out drawn-${name}.pdf`)
    }
    ok('convert d.glad --to html --out site')
    expect(existsSync(join(dir, 'site'))).toBe(true)
    ok('svg export s.svg --format png --out s.png')
  })

  it('no command is left out', () => {
    const all = defaultRegistry()
      .list()
      .map((command) => command.name)
    expect(all.filter((name) => !tried.has(name) && !ELSEWHERE.includes(name))).toEqual([])
    for (const name of ELSEWHERE) expect(gladoffice(name, '--help').code, name).toBe(0)
  })
})
