// SPDX-License-Identifier: Apache-2.0
// The export front door and the audio and music routes of convert (docs/spec/conversions.md,
// Export front door).
import { copyFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { PNG } from 'pngjs'
import { readWav, writeWav } from '@gladoffice/audio-core/wav'
import { defaultRegistry } from '../src/cli'
import { EXPORT_AREAS } from '../src/exports/routes'
import { findBrowser } from '../src/formats/diagrams'
import type { ExportArea } from '../src/exports/types'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { BUSINESS_DECK, deckAs, run, tempDir } from './helpers'

const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env })
const RATE = 8000

/** a second of a quiet tone */
function tone(dir: string, name: string): string {
  const left = new Float32Array(RATE)
  for (let i = 0; i < RATE; i++) left[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / RATE)
  const path = join(dir, name)
  writeFileSync(path, writeWav([left, left.slice()], RATE))
  return path
}

async function song(dir: string): Promise<string> {
  const r = await cli(['music', 'create', '--out', 'song.gladmusic', '--title', 'Front Door'], dir)
  expect(r.code, r.stdout).toBe(0)
  return join(dir, 'song.gladmusic')
}

let dir: string
let ctx: McpContext
let client: Client

beforeAll(async () => {
  dir = tempDir()
  ctx = createContext({ cwd: dir, env, log: () => {} })
  const server = await createMcpServer(ctx, { registry: defaultRegistry() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  client = new Client({ name: 'export', version: '0' })
  await client.connect(b)
})

afterAll(async () => {
  await client.close()
  disposeContext(ctx)
})

async function call(name: string, args: Record<string, unknown>) {
  const r = await client.callTool({ name, arguments: args })
  const text = (r.content as { type: string; text?: string }[]).find((c) => c.type === 'text')?.text
  return { isError: r.isError === true, text: text ?? '', json: () => JSON.parse(text ?? '') }
}

const formatsOf = (detail: { formats: { format: string; command: string }[] }) =>
  Object.fromEntries(detail.formats.map((f) => [f.format, f.command]))

describe('export front door', () => {
  it.skipIf(!findBrowser())(
    'discloses raster slide PDFs and exact single-page PNG output',
    async () => {
      const list = await cli(['export', BUSINESS_DECK], dir)
      expect(list.code, list.stdout).toBe(0)
      expect(
        list.json().detail.formats.find((format: { format: string }) => format.format === 'pdf')
          .note,
      ).toContain('Slide text cannot be selected, copied or searched in the result.')
      const pdf = join(dir, 'slides.pdf')
      const converted = await cli(
        ['convert', BUSINESS_DECK, '--to', 'pdf', '--scale', '1', '--out', pdf],
        dir,
      )
      expect(converted.code, converted.stdout).toBe(0)
      const read = await cli(['pdf', 'read', pdf, '--full'], dir)
      expect(read.code, read.stdout).toBe(0)
      const pages = read.json().detail.pages_read as { text: string }[]
      expect(pages).toHaveLength(5)
      expect(converted.json().detail.text_layer).toBe(
        pages.some((page) => page.text.trim().length > 0),
      )

      const guide = await cli(['guide', 'export'], dir)
      expect(guide.json().summary).toContain('writes exactly one 1080×1080 PNG at that path')
      const made = await cli(
        ['design', 'create', '--blank', '1080x1080', '--out', 'square.glad'],
        dir,
      )
      expect(made.code, made.stdout).toBe(0)
      const folder = tempDir()
      const out = join(folder, 'poster.png')
      const png = await cli(
        ['convert', 'square.glad', '--to', 'png', '--scale', '1', '--out', out],
        dir,
      )
      expect(png.code, png.stdout).toBe(0)
      expect(png.json().output_path).toBe(out)
      expect(readdirSync(folder)).toEqual(['poster.png'])
      expect(PNG.sync.read(readFileSync(out))).toMatchObject({ width: 1080, height: 1080 })
    },
    120_000,
  )

  it("export lists a file's formats with the command that makes each", async () => {
    const wav = tone(dir, 'list.wav')
    const r = await cli(['export', wav], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(formatsOf(r.json().detail)).toEqual({
      flac: 'convert',
      m4a: 'convert',
      mp3: 'convert',
      wav: 'audio render',
    })
    const mp3 = r.json().detail.formats.find((f: { format: string }) => f.format === 'mp3')
    expect(mp3).toMatchObject({ tool: 'convert', also: ['audio render'] })
    expect(mp3.run).toContain('gladoffice convert')

    const pdf = join(dir, 'empty.pdf')
    writeFileSync(pdf, '%PDF-1.4\n')
    const pages = (await cli(['export', pdf], dir)).json().detail.formats
    // the PDF editor's page pictures are a convert route; render draws them too
    expect(pages).toContainEqual(
      expect.objectContaining({ format: 'png', tool: 'convert', also: ['render'] }),
    )
    expect(pages).toContainEqual(expect.objectContaining({ format: 'docx', command: 'convert' }))

    const none = join(dir, 'x.unknownext')
    writeFileSync(none, 'x')
    const refused = await cli(['export', none], dir)
    expect(refused.code).toBe(1)
    expect(refused.json()).toMatchObject({ code: 'unsupported', detail: { supported: [] } })
    expect(refused.json().suggestion).toContain('guide export')
  })

  it('the listing reflects an export area added later', async () => {
    const fake: ExportArea = {
      name: 'fake',
      routes: { fakesrc: ['fakeout'] },
      notes: ['fakesrc → fakeout (a test area)'],
      load: async () => ({
        produce: async () => ({ bytes: new TextEncoder().encode('made'), detail: { fake: true } }),
      }),
    }
    const areas = EXPORT_AREAS as ExportArea[]
    areas.push(fake)
    try {
      const src = join(dir, 'a.fakesrc')
      writeFileSync(src, 'x')
      const list = await cli(['export', src], dir)
      expect(list.json().detail.formats).toEqual([
        expect.objectContaining({ format: 'fakeout', command: 'convert' }),
      ])
      const made = await cli(['export', src, '--to', 'fakeout'], dir)
      expect(made.code, made.stdout).toBe(0)
      expect(readFileSync(join(dir, 'a.fakeout'), 'utf8')).toBe('made')
      const guide = await cli(['guide', 'export'], dir)
      expect(guide.json().summary).toContain('| fakesrc | fakeout | `gladoffice convert` |')
      expect(guide.json().summary).toContain('fakesrc → fakeout (a test area)')
    } finally {
      areas.splice(areas.indexOf(fake), 1)
    }
  })

  it('export --to runs convert or the dedicated command', async () => {
    const wav = tone(dir, 'run.wav')
    const flac = await cli(['export', wav, '--to', 'flac'], dir)
    expect(flac.code, flac.stdout).toBe(0)
    expect(readFileSync(join(dir, 'run.flac')).subarray(0, 4).toString('latin1')).toBe('fLaC')
    // wav → wav is no convert route: audio render writes it, with its own options
    const again = await cli(
      ['export', wav, '--to', 'wav', '--out', 'run-24.wav', '--bits', '24'],
      dir,
    )
    expect(again.code, again.stdout).toBe(0)
    expect(again.json().detail).toMatchObject({ format: 'wav', bits: 24 })
    // an option the command it runs does not take is refused
    const wrong = await cli(['export', wav, '--to', 'flac', '--page', '2'], dir)
    expect(wrong.code).toBe(1)
    expect(wrong.json().code).toBe('invalid_argument')
    const nope = await cli(['export', wav, '--to', 'docx'], dir)
    expect(nope.json()).toMatchObject({
      code: 'unsupported',
      detail: { supported: ['flac', 'mp3', 'm4a', 'wav'] },
    })
  })
})

describe('convert: audio and music routes', () => {
  it('convert writes MP3 from WAV through audio render', async () => {
    const wav = tone(dir, 'voice.wav')
    const r = await cli(['convert', wav, '--to', 'mp3', '--bitrate', '128'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ format: 'mp3', bitrate: 128 })
    const mp3 = readFileSync(join(dir, 'voice.mp3'))
    // an MPEG frame sync or an ID3 tag
    expect(mp3[0] === 0xff || mp3.subarray(0, 3).toString('latin1') === 'ID3').toBe(true)
    // a folder of WAVs (the audit's batch)
    tone(dir, 'two.wav')
    const batch = await cli(['convert', '*.wav', '--to', 'mp3', '--out', 'mp3s'], dir)
    expect(batch.code, batch.stdout).toBe(0)
    expect(batch.json().status).toBe('ok')
    expect(existsSync(join(dir, 'mp3s', 'two.mp3'))).toBe(true)
  }, 60_000)

  it.skipIf(!findBrowser())(
    'convert writes WAV from an MP3 the CLI renders, decoded in the browser',
    async () => {
      const wav = tone(dir, 'tune.wav')
      const mp3 = join(dir, 'tune.mp3')
      expect((await cli(['audio', 'render', wav, '--out', mp3], dir)).code).toBe(0)
      const listed = await cli(['export', mp3], dir)
      expect(formatsOf(listed.json().detail)).toMatchObject({ wav: 'convert', flac: 'convert' })
      const r = await cli(['convert', mp3, '--to', 'wav', '--out', 'tune-back.wav'], dir)
      expect(r.code, r.stdout).toBe(0)
      const back = readWav(readFileSync(join(dir, 'tune-back.wav')))
      expect(Math.abs(back.channels[0]!.length / back.sampleRate - 1)).toBeLessThan(0.05)
    },
    120_000,
  )

  it.skipIf(!findBrowser())(
    "convert and export write a video's sound as a sound file",
    async () => {
      for (const ext of ['mp4', 'webm']) {
        const clip = join(dir, `clip.${ext}`)
        copyFileSync(
          join(__dirname, `../../../e2e/fixtures/conversion-matrix/viewers/clip.${ext}`),
          clip,
        )
        const listed = await cli(['export', clip], dir)
        expect(formatsOf(listed.json().detail)).toMatchObject({ wav: 'convert', mp3: 'convert' })
        const r = await cli(['convert', clip, '--to', 'wav', '--out', `${ext}-sound.wav`], dir)
        expect(r.code, r.stdout).toBe(0)
        // and through export's own run
        const e = await cli(['export', clip, '--to', 'wav', '--out', `${ext}-export.wav`], dir)
        expect(e.code, e.stdout).toBe(0)
        for (const name of [`${ext}-sound.wav`, `${ext}-export.wav`])
          expect(readWav(readFileSync(join(dir, name))).channels[0]!.length).toBeGreaterThan(0)
      }
    },
    120_000,
  )

  it("a potx's zip is the slide pictures, as a pptx's", async () => {
    const potx = deckAs('potx', dir, 'notes-deck')
    const formats = (await cli(['export', potx], dir)).json().detail.formats as {
      format: string
      note?: string
    }[]
    expect(formats.find((f) => f.format === 'zip')?.note).toBe(
      'The slide pictures, one PNG per slide.',
    )
  })

  it.skipIf(!findBrowser())(
    'export of a potx with --page runs render, as before the template routes',
    async () => {
      const potx = deckAs('potx', dir, 'pitch')
      const r = await cli(
        ['export', potx, '--to', 'png', '--page', '0', '--out', 'pitch-pages'],
        dir,
      )
      expect(r.code, r.stdout).toBe(0)
      expect(readdirSync(join(dir, 'pitch-pages')).filter((n) => n.endsWith('.png'))).toHaveLength(
        1,
      )
    },
    120_000,
  )

  it('convert writes a PDF score from gladmusic through music render', async () => {
    const path = await song(dir)
    const r = await cli(['convert', path, '--to', 'pdf', '--no-accompaniment'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail).toMatchObject({ format: 'pdf', accompaniment: false })
    expect(readFileSync(join(dir, 'song.pdf')).subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const mp3 = await cli(['convert', path, '--to', 'mp3', '--end', '1'], dir)
    expect(mp3.code, mp3.stdout).toBe(0)
    expect(mp3.json().detail).toMatchObject({ format: 'mp3' })
  }, 120_000)

  it('convert refuses an option of the other area', async () => {
    const path = join(dir, 'song.gladmusic')
    if (!existsSync(path)) await song(dir)
    const music = await cli(
      ['convert', path, '--to', 'wav', '--out', 'b.wav', '--bitrate', '128'],
      dir,
    )
    expect(music.code).toBe(1)
    expect(music.json().code).toBe('invalid_argument')
    const wav = tone(dir, 'other.wav')
    const sound = await cli(['convert', wav, '--to', 'flac', '--start', '1'], dir)
    expect(sound.code).toBe(1)
    expect(sound.json().code).toBe('invalid_argument')
  })

  it("a refusal lists the source's targets as an array and names the dedicated command", async () => {
    const wav = tone(dir, 'refuse.wav')
    const r = await cli(['convert', wav, '--to', 'docx'], dir)
    expect(r.code).toBe(1)
    expect(r.json().detail.supported).toEqual(['flac', 'mp3', 'm4a'])
    const docx = join(dir, 'pages.docx')
    copyFileSync(
      join(import.meta.dirname, '../../../e2e/fixtures/conversion-matrix/matrix.docx'),
      docx,
    )
    const png = await cli(['convert', docx, '--to', 'png'], dir)
    expect(png.json().code).toBe('unsupported')
    expect(Array.isArray(png.json().detail.supported)).toBe(true)
    expect(png.json().suggestion).toContain('gladoffice render pages.docx')
  })

  it('a batch with skipped files is partial', async () => {
    const wav = tone(dir, 'mixed.wav')
    const md = join(dir, 'mixed.md')
    writeFileSync(md, '# A\n')
    const r = await cli(['convert', wav, md, '--to', 'flac', '--out', 'mixed'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().status).toBe('partial')
    expect(r.json().detail.skipped).toHaveLength(1)
  })

  it('guide export lists every route and the categories', async () => {
    const r = await cli(['guide', 'export'], dir)
    expect(r.code, r.stdout).toBe(0)
    const text: string = r.json().summary
    expect(text).toContain('| wav | flac, mp3, m4a | `gladoffice convert` |')
    expect(text).toContain('| wav | wav | `gladoffice audio render` |')
    expect(text).toContain('| docx | png | `gladoffice render` (one PNG per page, in a folder) |')
    expect(text).toMatch(/- music: [^\n]*gladmusic/)
    expect(text).toMatch(/- code: [^\n]*\bmd\b/)
    const domains = await cli(['guide'], dir)
    expect(domains.json().summary).toMatch(/^ {2}export: /m)
    const help = await run(['help', 'convert'], { cwd: dir, env })
    expect(help.stdout).toContain('guide export')
  })

  it('the MCP export tool lists and converts', async () => {
    const wav = tone(dir, 'mcp.wav')
    const list = await call('export', { file: wav })
    expect(list.isError, list.text).toBe(false)
    expect(formatsOf(list.json().detail)).toMatchObject({ mp3: 'convert' })
    const made = await call('export', { file: wav, to: 'flac' })
    expect(made.isError, made.text).toBe(false)
    expect(existsSync(join(dir, 'mcp.flac'))).toBe(true)
    const guide = await client.readResource({ uri: 'gladoffice://guide/export' })
    expect((guide.contents[0] as { text: string }).text).toContain('| source | targets | command |')
  })
})
