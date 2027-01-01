// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import { strToU8, zipSync } from 'fflate'
import { PDFDocument } from 'pdf-lib'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { writeWav } from '@gladoffice/audio-core/wav'
import { defaultRegistry } from '../src/cli'
import { fetchToFile, FileStore, safeName } from '../src/mcp/files'
import { startHttp, type HttpHandle } from '../src/mcp/http'
import { attachOutputs, defaultOut, materializeInputs } from '../src/mcp/remote'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { resolveTools } from '../src/mcp/tools'
import type { JsonOk } from '../src/result'
import { tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')
const TOKEN = 'secret-token'

const registry = defaultRegistry()

type Content = {
  type: string
  text?: string
  uri?: string
  resource?: { uri: string; blob?: string }
}

describe('gladoffice mcp --http', () => {
  let handle: HttpHandle
  let client: Client
  let dir: string
  const headers = { authorization: `Bearer ${TOKEN}` }

  beforeAll(async () => {
    dir = tempDir()
    handle = await startHttp({
      port: 0,
      host: '127.0.0.1',
      token: TOKEN,
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_ALLOWED_ROOTS: '' },
      log: () => {},
      registry,
    })
    client = new Client({ name: 'test', version: '0' })
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${handle.url}/mcp`), {
        requestInit: { headers },
      }),
    )
  })

  afterAll(async () => {
    await client.close().catch(() => undefined)
    await handle.close()
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as Content[]
    const text = content.find((c) => c.type === 'text')?.text ?? ''
    return { isError: r.isError === true, content, text, json: () => JSON.parse(text) }
  }

  const upload = async (name: string, bytes: Buffer): Promise<string> => {
    const res = await fetch(`${handle.url}/files/${name}`, {
      method: 'PUT',
      headers,
      body: new Uint8Array(bytes),
    })
    expect(res.status).toBe(201)
    const body = (await res.json()) as { url: string; name: string; size: number }
    expect(body).toMatchObject({ name, size: bytes.byteLength })
    return body.url
  }

  it('refuses every route but /health without the bearer token', async () => {
    expect((await fetch(`${handle.url}/health`)).status).toBe(200)
    expect((await fetch(`${handle.url}/files/x.docx`, { method: 'PUT', body: 'x' })).status).toBe(
      401,
    )
    const mcp = await fetch(`${handle.url}/mcp`, {
      method: 'POST',
      headers: { authorization: 'Bearer wrong', 'content-type': 'application/json' },
      body: '{}',
    })
    expect(mcp.status).toBe(401)
  })

  it('tells the model it is remote and makes out optional', async () => {
    expect(client.getInstructions()).toContain(`curl -T report.docx ${handle.url}/files/`)
    const { tools } = await client.listTools()
    const names = tools.map((t) => t.name)
    expect(names).toContain('docs_apply')
    const create = tools.find((t) => t.name === 'create_docx')!
    expect(create.inputSchema.required ?? []).not.toContain('out')
    const props = create.inputSchema.properties as Record<string, { description?: string }>
    expect(props.out?.description).toContain('download URL')
    const info = tools.find((t) => t.name === 'info')!
    const infoProps = info.inputSchema.properties as Record<string, { description?: string }>
    expect(infoProps.file?.description).toContain('or a URL')
    const apply = tools.find((t) => t.name === 'docs_apply')!
    const ops = (
      apply.inputSchema.properties as Record<string, { items?: { required?: string[] } }>
    ).ops!
    expect(ops.items?.required).toEqual(['op'])
  })

  it('reads an uploaded file through its URL', async () => {
    const url = await upload('report.docx', readFileSync(DOCX))
    expect(url).toMatch(new RegExp(`^${handle.url}/files/[a-f0-9]{16}/report\\.docx$`))
    const r = await call('info', { file: url })
    expect(r.isError).toBe(false)
    expect(r.json()).toMatchObject({ status: 'ok', tool: 'info', detail: { format: 'docx' } })
  })

  it('edits an uploaded file and hands the result back as a download and a resource', async () => {
    const url = await upload('edit.docx', readFileSync(DOCX))
    const before = await call('docs_read', { file: url, range: '0', full: true })
    const first = (before.json().detail.items[0].text as string).split(' ')[0]!
    const r = await call('docs_apply', {
      file: url,
      ops: [{ op: 'findReplace', find: first, replace: 'GLADOFFICE' }],
    })
    expect(r.isError).toBe(false)
    const ok = r.json()
    expect(ok.output_url).toMatch(/\/files\/[a-f0-9]{16}\/edit\.docx$/)
    const resource = r.content.find((c) => c.type === 'resource')!
    expect(resource.resource?.uri).toBe(ok.output_url)
    expect(resource.resource?.blob).toBeTruthy()

    const download = await fetch(ok.output_url, { headers })
    expect(download.status).toBe(200)
    expect(download.headers.get('content-type')).toContain('wordprocessingml')
    const bytes = Buffer.from(await download.arrayBuffer())
    expect(bytes.equals(Buffer.from(resource.resource!.blob!, 'base64'))).toBe(true)
    const local = join(dir, 'edited.docx')
    writeFileSync(local, bytes)
    const check = await call('docs_read', { file: local, range: '0', full: true })
    expect(check.isError).toBe(true)
    expect(check.json().code).toBe('outside_allowed_roots')
  })

  it('hands back every file an op writes beside its output', async () => {
    const pdf = await PDFDocument.create()
    for (let i = 0; i < 4; i++) pdf.addPage([200, 200])
    const url = await upload('deck.pdf', Buffer.from(await pdf.save()))
    const r = await call('pdf_apply', {
      file: url,
      ops: [{ op: 'pdf_pages_nup', perSheet: 2, direction: 'horizontal', separator: false }],
    })
    expect(r.isError, r.text).toBe(false)
    const [output] = r.json().detail.outputs as { url?: string }[]
    expect(output!.url).toMatch(/\/files\/[a-f0-9]{16}\/deck-nup\.pdf$/)
    const download = await fetch(output!.url!, { headers })
    expect(
      (await PDFDocument.load(new Uint8Array(await download.arrayBuffer()))).getPageCount(),
    ).toBe(2)
  })

  it('hands back no file a dry run only planned, even when one exists at that path', async () => {
    // Codex review cli-parity r2 P1: the planned N-up path named an unrelated file
    const pdf = await PDFDocument.create()
    for (let i = 0; i < 4; i++) pdf.addPage([200, 200])
    const url = await upload('plan.pdf', Buffer.from(await pdf.save()))
    // a batch whose only output is one new PDF writes it to out exactly
    writeFileSync(join(dir, 'secret.pdf'), 'not for the client')
    const r = await call('pdf_apply', {
      file: url,
      out: join(dir, 'secret.pdf'),
      dry_run: true,
      ops: [{ op: 'pdf_pages_nup', perSheet: 2, direction: 'horizontal', separator: false }],
    })
    expect(r.isError, r.text).toBe(false)
    const [output] = r.json().detail.outputs as { path: string; url?: string }[]
    expect(output!.path).toBe(join(dir, 'secret.pdf'))
    expect(output!.url).toBeUndefined()
    expect(r.text).not.toContain('/files/')
  })

  it('hands back every file an archive extraction writes', async () => {
    const url = await upload(
      'pack.zip',
      Buffer.from(zipSync({ 'a.txt': strToU8('a'), 'docs/b.txt': strToU8('b') })),
    )
    const r = await call('archive_read', { file: url, out: 'unpacked' })
    expect(r.isError, r.text).toBe(false)
    const detail = r.json().detail as { files: string[]; file_urls: string[] }
    expect(detail.file_urls).toHaveLength(2)
    for (const link of detail.file_urls) expect((await fetch(link, { headers })).status).toBe(200)
  })

  it('hands back every file an audio project unpack writes', async () => {
    const tone = new Float32Array(4800).map((_, i) => 0.2 * Math.sin(i / 10))
    const wav = await upload('tone.wav', Buffer.from(writeWav([tone], 48000)))
    const made = await call('audio_apply', {
      file: wav,
      ops: [{ op: 'addLabel', text: 'A', at: 0 }],
      out: 'tone.gladaudio',
    })
    expect(made.isError, made.text).toBe(false)
    const r = await call('audio_unpack', { file: made.json().output_url, folder: 'tone-folder' })
    expect(r.isError, r.text).toBe(false)
    const detail = r.json().detail as { files: string[]; file_urls: string[]; entries: number }
    // a new folder: every entry of the project is a file written
    expect(detail.files).toHaveLength(detail.entries)
    expect(detail.files.map((f) => f.split(/[\\/]/).pop())).toContain('mimetype')
    expect(detail.file_urls).toHaveLength(detail.files.length)
    for (const link of detail.file_urls) expect((await fetch(link, { headers })).status).toBe(200)
  })

  it('hands back every page picture of a batch conversion', async () => {
    const urls = []
    for (const name of ['a.pdf', 'b.pdf']) {
      const pdf = await PDFDocument.create()
      for (let i = 0; i < 2; i++) pdf.addPage([100, 100])
      urls.push(await upload(name, Buffer.from(await pdf.save())))
    }
    const r = await call('convert', { files: urls, to: 'png', out: 'pictures' })
    expect(r.isError, r.text).toBe(false)
    const detail = r.json().detail as { files: string[]; file_urls: string[] }
    expect(detail.files.map((f) => f.split(/[\\/]/).pop())).toEqual([
      'a-01.png',
      'a-02.png',
      'b-01.png',
      'b-02.png',
    ])
    expect(detail.file_urls).toHaveLength(4)
    for (const link of detail.file_urls) {
      expect(link).toMatch(/\/files\/[a-f0-9]{16}\/[ab]-0[12]\.png$/)
      expect((await fetch(link, { headers })).status).toBe(200)
    }
  })

  it('creates a document without an out path and returns the file', async () => {
    const r = await call('create_docx', { markdown: '# Remote\n\nHello from far away.' })
    expect(r.isError).toBe(false)
    const ok = r.json()
    expect(ok.output_path).toMatch(/document\.docx$/)
    expect(ok.output_url).toMatch(/\/document\.docx$/)
    expect(r.content.some((c) => c.type === 'resource')).toBe(true)
    const again = await call('docs_read', { file: ok.output_url, range: '0', full: true })
    expect(again.json().detail.items[0].text).toContain('Remote')
  })

  it('hands back a QR code and reads one through its URL', async () => {
    const input = { text: 'hello' }
    const svg = (await call('everyday', { name: 'qr_make', input })).json()
    expect(svg.output_url).toMatch(/\/qr\.svg$/)
    const png = (await call('everyday', { name: 'qr_make', input, out: 'code.png' })).json()
    expect(png.output_url).toMatch(/\/code\.png$/)
    const read = await call('everyday', { name: 'qr_read', input: { file: png.output_url } })
    expect(read.json().detail.codes).toEqual([{ text: 'hello', kind: 'text' }])
    const sum = await call('everyday', { name: 'calc', input: { expression: '1+1' } })
    expect(sum.json()).not.toHaveProperty('output_url')
  })

  it('reports an unreachable URL as a file error', async () => {
    const r = await call('info', { file: `${handle.url}/files/0123456789abcdef/gone.docx` })
    expect(r.isError).toBe(true)
    expect(r.json()).toMatchObject({ code: 'file_not_found' })
  })

  it('keeps sessions apart: a relative deck folder is private to its session', async () => {
    const other = new Client({ name: 'other', version: '0' })
    await other.connect(
      new StreamableHTTPClientTransport(new URL(`${handle.url}/mcp`), {
        requestInit: { headers },
      }),
    )
    try {
      const start = await client.callTool({
        name: 'deck_start',
        arguments: {
          dir: 'deck',
          style: '# Style\n\nPalette: #112233 on white.',
          outline: {
            core_hook: 'One page, kept private',
            pages: [
              {
                title: 'Cover',
                type: 'cover',
                layout: 'cover_typography_hero',
                brief:
                  'Cover: the title and the one 2024 figure from the brief, source line under it.',
                image_queries: [],
              },
            ],
          },
        },
      })
      const startText = (start.content as Content[])[0]!.text!
      expect(JSON.parse(startText).status).not.toBe('error')
      const peek = await other.callTool({ name: 'deck_build', arguments: { dir: 'deck' } })
      const peekText = (peek.content as Content[])[0]!.text!
      expect(JSON.parse(peekText)).toMatchObject({ status: 'error', code: 'missing_argument' })
    } finally {
      await other.close()
    }
  })

  it("keeps sessions apart: one session cannot read another's output by its path", async () => {
    const other = new Client({ name: 'other', version: '0' })
    await other.connect(
      new StreamableHTTPClientTransport(new URL(`${handle.url}/mcp`), {
        requestInit: { headers },
      }),
    )
    try {
      const mine = (await call('create_docx', { markdown: '# Private\n\nOnly mine.' })).json()
      const peek = await other.callTool({
        name: 'docs_read',
        arguments: { file: mine.output_path, range: '0', full: true },
      })
      const text = (peek.content as Content[])[0]!.text!
      expect(peek.isError).toBe(true)
      expect(JSON.parse(text).code).toBe('outside_allowed_roots')
      const plant = await other.callTool({
        name: 'create_docx',
        arguments: {
          markdown: '# Planted',
          out: mine.output_path.replace(/[^/\\]+$/, 'planted.docx'),
        },
      })
      expect(plant.isError).toBe(true)
      expect(JSON.parse((plant.content as Content[])[0]!.text!).code).toBe('outside_allowed_roots')
      // this session still reads its own output
      const own = await call('docs_read', { file: mine.output_path, range: '0', full: true })
      expect(own.json().detail.items[0].text).toContain('Private')
    } finally {
      await other.close()
    }
  })

  it('answers /health and 404s elsewhere', async () => {
    const health = (await (await fetch(`${handle.url}/health`)).json()) as { sessions: number }
    expect(health.sessions).toBeGreaterThanOrEqual(1)
    expect((await fetch(`${handle.url}/nope`, { headers })).status).toBe(404)
  })
})

describe('http mode with GLADOFFICE_ALLOWED_ROOTS set', () => {
  it('still lets the tools read uploads', async () => {
    const roots = tempDir()
    const handle = await startHttp({
      port: 0,
      cwd: roots,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_ALLOWED_ROOTS: roots },
      log: () => {},
      registry,
    })
    const client = new Client({ name: 'roots', version: '0' })
    try {
      await client.connect(new StreamableHTTPClientTransport(new URL(`${handle.url}/mcp`)))
      const res = await fetch(`${handle.url}/files/r.docx`, {
        method: 'PUT',
        body: new Uint8Array(readFileSync(DOCX)),
      })
      const { url } = (await res.json()) as { url: string }
      const r = await client.callTool({ name: 'info', arguments: { file: url } })
      expect(r.isError ?? false).toBe(false)
      const local = join(roots, 'local.docx')
      writeFileSync(local, readFileSync(DOCX))
      const l = await client.callTool({ name: 'info', arguments: { file: local } })
      expect(l.isError ?? false).toBe(false)
    } finally {
      await client.close().catch(() => undefined)
      await handle.close()
    }
  })
})

describe('remote defaults', () => {
  it('fills out for every tool that writes PNGs or creates a file', () => {
    const ctx = createContext({ cwd: tempDir(), env: process.env, log: () => {}, mode: 'http' })
    try {
      const tools = new Map(resolveTools(registry).map((t) => [t.name, t]))
      const args: Record<string, unknown> = { file: 'x.pdf' }
      defaultOut(tools.get('render')!, args, ctx)
      expect(String(args.out)).toMatch(new RegExp(`^${ctx.scratchDir}/render-`))
      const created: Record<string, unknown> = { from: 'notes.md' }
      defaultOut(tools.get('create_docx')!, created, ctx)
      expect(String(created.out)).toMatch(/\/notes\.docx$/)
      const kept: Record<string, unknown> = { file: 'a.docx', out: 'b.docx' }
      defaultOut(tools.get('docs_apply')!, kept, ctx)
      expect(kept.out).toBe('b.docx')
      const inPlace: Record<string, unknown> = { file: 'a.docx' }
      defaultOut(tools.get('docs_apply')!, inPlace, ctx)
      expect(inPlace.out).toBeUndefined()
      // every tool whose out is required on stdio gets one, with the extension it writes
      for (const tool of tools.values()) {
        if (!tool.params.some((p) => p.key === 'out' && p.required)) continue
        const given: Record<string, unknown> = { file: 'letter.docx', id: 'minuet' }
        defaultOut(tool, given, ctx)
        expect(given.out, tool.name).toBeDefined()
      }
      const merged: Record<string, unknown> = { file: 'letter.docx' }
      defaultOut(tools.get('merge')!, merged, ctx)
      expect(String(merged.out)).toMatch(/\/letter\.docx$/)
      const song: Record<string, unknown> = {}
      defaultOut(tools.get('music_create')!, song, ctx)
      expect(String(song.out)).toMatch(/\.gladmusic$/)
      const opened: Record<string, unknown> = { id: 'minuet' }
      defaultOut(tools.get('music_library_open')!, opened, ctx)
      expect(String(opened.out)).toMatch(/\/minuet\.gladmusic$/)
      const drawing: Record<string, unknown> = { width: 10, height: 10 }
      defaultOut(tools.get('svg_create')!, drawing, ctx)
      expect(String(drawing.out)).toMatch(/\.svg$/)
      const mix: Record<string, unknown> = { file: 'a.wav' }
      defaultOut(tools.get('audio_render')!, mix, ctx)
      expect(String(mix.out)).toMatch(/\.wav$/)
      const packed: Record<string, unknown> = { folder: 'talk.gladaudio' }
      defaultOut(tools.get('audio_pack')!, packed, ctx)
      expect(String(packed.out)).toMatch(/\/talk\.gladaudio$/)
      const score: Record<string, unknown> = { file: 's.gladmusic', format: 'pdf' }
      defaultOut(tools.get('music_render')!, score, ctx)
      expect(String(score.out)).toMatch(/\.pdf$/)
    } finally {
      disposeContext(ctx)
    }
  })
})

describe('remote downloads', () => {
  it('links only the files the request wrote, never an input or a planned path', () => {
    const work = tempDir()
    const ctx = createContext({ cwd: work, env: process.env, log: () => {}, mode: 'http' })
    const files = new FileStore(join(work, 'store'))
    try {
      const written = join(work, 'deck.pptx')
      const other = join(work, 'other.pdf')
      writeFileSync(written, 'deck')
      writeFileSync(other, 'not written')
      // a deck spec's page files are inputs named by their basename: package.json is one in
      // the server's working directory
      const ok = {
        status: 'ok',
        tool: 'create_pptx',
        summary: '',
        output_path: other,
        detail: {
          files: ['package.json'],
          outputs: [{ path: other }, { path: written }],
        },
      } as JsonOk
      const remote = { ...ctx, files, baseUrl: 'http://h:1' }
      const content = attachOutputs(ok, remote, new Set([written]))
      expect(content).toEqual([])
      expect('output_url' in ok).toBe(false)
      expect(ok.detail!.file_urls).toEqual([undefined])
      const [planned, made] = ok.detail!.outputs as { url?: string }[]
      expect(planned!.url).toBeUndefined()
      expect(made!.url).toMatch(/^http:\/\/h:1\/files\/[a-f0-9]{16}\/deck\.pptx$/)
      // the written output itself
      const own = { ...ok, output_path: written, detail: {} } as JsonOk
      expect(attachOutputs(own, remote, new Set([written]))).toHaveLength(1)
      // a video's .srt beside it gets its link; `files` as a count (an archive listing) is no list
      const srt = join(work, 'deck.srt')
      writeFileSync(srt, '1')
      const video = { ...ok, output_path: other, detail: { srt, files: 2 } } as JsonOk
      attachOutputs(video, remote, new Set([srt]))
      expect(video.detail!.srt_url).toMatch(/\/deck\.srt$/)
      expect('file_urls' in video.detail!).toBe(false)
    } finally {
      files.dispose()
      disposeContext(ctx)
    }
  })
})

describe('remote inputs', () => {
  it('everyday fetches nothing but the file of a function that has one, all its fields known', async () => {
    const asked: unknown[] = []
    const files = { resolveOwnUrl: (url: string) => (asked.push(url), '/uploads/a.png') }
    const ctx = createContext({ cwd: tempDir(), env: process.env, log: () => {}, mode: 'http' })
    const own = { ...ctx, files: files as unknown as McpContext['files'] }
    const tool = resolveTools(registry).find(({ name }) => name === 'everyday')!
    const file = 'http://h:1/files/abc/a.png'
    try {
      for (const args of [
        { name: 'calc', input: { expression: '1', file } },
        { name: 'qr_reed', input: { file } },
        { name: 'constructor', input: { file } },
        { input: { file } },
        { name: 'qr_read', input: { file, url: 'x' } },
      ] as Record<string, unknown>[]) {
        const given = structuredClone(args)
        await materializeInputs(tool, args, own)
        expect(args).toEqual(given)
      }
      expect(asked).toEqual([])
      const read: Record<string, unknown> = { name: 'qr_read', input: { file } }
      await materializeInputs(tool, read, own)
      expect(read.input).toEqual({ file: '/uploads/a.png' })
    } finally {
      disposeContext(ctx)
    }
  })

  it('takes a URL for every parameter that names a file, a list too, never for a folder', async () => {
    const ctx = createContext({ cwd: tempDir(), env: process.env, log: () => {}, mode: 'http' })
    const local = (url: string) => `/uploads/${url.split('/').pop()}`
    const own = { ...ctx, files: { resolveOwnUrl: local } as unknown as McpContext['files'] }
    try {
      const tools = new Map(resolveTools(registry).map((t) => [t.name, t]))
      const u = (name: string) => `http://h:1/files/abc/${name}`
      const convert: Record<string, unknown> = { files: [u('a.docx'), u('b.docx')], to: 'pdf' }
      await materializeInputs(tools.get('convert')!, convert, own)
      expect(convert.files).toEqual(['/uploads/a.docx', '/uploads/b.docx'])
      const replace: Record<string, unknown> = { file: u('d.pptx'), spec_file: u('p.json') }
      await materializeInputs(tools.get('slides_replace')!, replace, own)
      expect(replace.spec_file).toBe('/uploads/p.json')
      const design: Record<string, unknown> = { template: u('t.json'), out: 'x.glad' }
      await materializeInputs(tools.get('design_create')!, design, own)
      expect(design.template).toBe('/uploads/t.json')
      const check: Record<string, unknown> = { file: u('x.glad'), brief: u('brief.txt') }
      await materializeInputs(tools.get('design_check')!, check, own)
      expect(check.brief).toBe('/uploads/brief.txt')
      // a folder is never a URL: spec_dir stays as given
      const deck: Record<string, unknown> = { spec_dir: u('pages'), out: 'd.pptx' }
      await materializeInputs(tools.get('create_pptx')!, deck, own)
      expect(deck.spec_dir).toBe(u('pages'))
    } finally {
      disposeContext(ctx)
    }
  })
})

describe('file store and fetch guard', () => {
  it('sanitises names and expires idle entries', () => {
    expect(safeName('../../etc/passwd')).toBe('passwd')
    expect(safeName('C:\\Users\\me\\Q3 report (final).docx')).toBe('Q3 report (final).docx')
    expect(safeName('   ', 'upload.bin')).toBe('upload.bin')
    const long = safeName(`${'a'.repeat(300)}.txt`)
    expect(long.length).toBeLessThanOrEqual(128)
    expect(long.endsWith('.txt')).toBe(true)
    const store = new FileStore(join(tempDir(), 'store'), 1000)
    const target = store.uploadTarget('a.txt')
    writeFileSync(target, 'hi')
    const stored = store.expose(target)
    expect(store.expose(target).id).toBe(stored.id)
    expect(store.resolveOwnUrl(`http://h:1/files/${stored.id}/a.txt`)).toBe(target)
    expect(store.resolveOwnUrl(`http://h:1/files/${stored.id}`)).toBeUndefined()
    store.sweep(Date.now() + 5000)
    expect(store.get(stored.id)).toBeUndefined()
    expect(existsSync(target)).toBe(false)
    store.dispose()
  })

  it('downloads by IP and by host name, keeping the remote name, and refuses link-local hosts', async () => {
    const server: Server = createServer((req, res) => {
      if (req.url === '/redirect') {
        res.writeHead(302, { location: '/dir/data.csv' })
        res.end()
        return
      }
      res.writeHead(200, { 'content-type': 'text/csv' })
      res.end('a,b\n1,2\n')
    })
    await new Promise<void>((r) => server.listen(0, r))
    const port = (server.address() as { port: number }).port
    try {
      const dir = tempDir()
      const path = await fetchToFile(`http://127.0.0.1:${port}/redirect`, dir)
      expect(path.endsWith('/data.csv')).toBe(true)
      expect(readFileSync(path, 'utf8')).toBe('a,b\n1,2\n')
      const byName = await fetchToFile(`http://localhost:${port}/dir/data.csv`, dir)
      expect(readFileSync(byName, 'utf8')).toBe('a,b\n1,2\n')
      for (const host of ['169.254.169.254', '[::ffff:a9fe:a9fe]', '[fd00:ec2:0:0:0:0:0:254]']) {
        await expect(fetchToFile(`http://${host}/latest/meta-data`, dir)).rejects.toThrow(
          'refusing to fetch',
        )
      }
      await expect(fetchToFile(`ftp://127.0.0.1/x`, dir)).rejects.toThrow('only http(s)')
      await expect(
        fetchToFile(`http://127.0.0.1:${port}/big.csv`, dir, { maxBytes: 4 }),
      ).rejects.toThrow('exceeds')
    } finally {
      server.close()
    }
  })
})
