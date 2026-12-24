// SPDX-License-Identifier: Apache-2.0
// `gladoffice subtitles` and its MCP tools (docs/spec/subtitles.md, 8).
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { SUBTITLE_FORMATS } from '@gladoffice/subtitles-core/document'
import { encodeText } from '@gladoffice/platform/text-legacy'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { SUBTITLES } from '../src/commands/convert'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const VTT = `WEBVTT

NOTE kept

intro
00:01.000 --> 00:03.000 line:0
<v Ann>Hello there

00:04.000 --> 00:06.000
Second
`

const file = (content: string | Uint8Array, name = 'film.vtt') => {
  const path = join(tempDir(), name)
  writeFileSync(path, content)
  return path
}
const apply = (path: string, ops: unknown[], extra: string[] = []) =>
  run([
    'subtitles',
    'apply',
    path,
    '--ops',
    file(JSON.stringify(ops), 'ops.json'),
    ...extra,
    '--json',
  ])

describe('gladoffice subtitles', () => {
  it('reads cues in parts', async () => {
    const path = file(VTT)
    const all = (await run(['subtitles', 'read', path, '--json'])).json().detail
    expect(all).toMatchObject({ format: 'vtt', encoding: 'utf-8', cues: 2, seconds: 6 })
    expect(all.content[0]).toMatchObject({ id: 1, start: 1, end: 3, plain: 'Hello there' })
    const part = (await run(['subtitles', 'read', path, '--count', '1', '--json'])).json().detail
    expect(part.more).toEqual({ from: 2 })
    const rest = await run(['subtitles', 'read', path, '--from', '2'])
    expect(rest.stdout).toContain('2 0:04.000-0:06.000 Second')
    expect((await run(['subtitles', 'read', path, '--from', '3', '--json'])).json().code).toBe(
      'out_of_range',
    )
  })

  it('edits in place and leaves the rest of the file as it is', async () => {
    const path = file(VTT)
    const r = await apply(path, [
      { op: 'shift', seconds: 1, from: 2 },
      { op: 'replaceText', find: 'there', replace: 'you' },
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.records).toEqual([
      { op: 'shift', cues: 1 },
      { op: 'replaceText', cues: 1 },
    ])
    expect(readFileSync(path, 'utf8')).toBe(
      VTT.replace('there', 'you').replace('00:04.000 --> 00:06', '00:05.000 --> 00:07'),
    )
  })

  it('a refused op writes nothing and is explained', async () => {
    const path = file(VTT)
    const r = await apply(path, [{ op: 'setCue', id: 7, text: 'x' }])
    expect(r.code).toBe(1)
    expect(r.json()).toMatchObject({ code: 'target_not_found' })
    expect(r.json().suggestion).toContain('gladoffice subtitles read <file> --json')
    expect(readFileSync(path, 'utf8')).toBe(VTT)
  })

  it('writes another format and names what it cannot hold', async () => {
    const path = file(VTT)
    const out = join(tempDir(), 'film.srt')
    const r = await apply(path, [{ op: 'setCue', id: 2, text: 'Last' }], ['--out', out])
    expect(readFileSync(out, 'utf8')).toBe(
      '1\n00:00:01,000 --> 00:00:03,000\nHello there\n\n2\n00:00:04,000 --> 00:00:06,000\nLast\n',
    )
    expect(r.json().warnings).toEqual([
      {
        code: 'subtitle_losses',
        message: '.srt cannot hold: positions; speaker names; comments; cue identifiers',
      },
    ])
    expect(readFileSync(path, 'utf8')).toBe(VTT)
  })

  it('makes a new file from addCue', async () => {
    const path = join(tempDir(), 'new.srt')
    const ops = [{ op: 'addCue', start: 1, end: 2.5, text: 'Hello' }]
    expect((await apply(path, ops, ['--dry-run'])).code).toBe(0)
    expect(existsSync(path)).toBe(false)
    expect((await apply(path, ops)).code).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe('1\n00:00:01,000 --> 00:00:02,500\nHello\n')
  })

  it('keeps a GB18030 file in its encoding, and in UTF-8 what that lacks', async () => {
    const text = '1\n00:00:01,000 --> 00:00:04,000\n今天天气很好，我们出去走走\n'
    const path = file((await encodeText(text, 'gb18030', false))!, 'zh.srt')
    const r = await apply(path, [{ op: 'shift', seconds: 1 }])
    expect(r.json().warnings).toBeUndefined()
    expect(new TextDecoder('gb18030').decode(readFileSync(path))).toBe(
      text.replace('01,000', '02,000').replace('04,000', '05,000'),
    )
    const latin = file(
      (await encodeText(`${text.slice(0, 32)}Café déjà vu\n`, 'windows-1252', false))!,
      'fr.srt',
    )
    const changed = await apply(latin, [{ op: 'setCue', id: 1, text: 'Café 好' }])
    expect(changed.json().warnings[0].code).toBe('encoding_changed')
    expect(readFileSync(latin, 'utf8')).toContain('Café 好')
  })

  it('says when the encoding is only guessed, and does not write over such a file', async () => {
    const text = '1\n00:00:01,000 --> 00:00:02,000\nПривет, как дела?\n'
    const bytes = (await encodeText(text, 'windows-1251', false))!
    const path = file(bytes, 'ru.srt')
    const codes = async (args: string[]) =>
      (await run([...args, '--json'])).json().warnings.map(({ code }: { code: string }) => code)
    expect(await codes(['subtitles', 'read', path])).toEqual(['encoding_doubtful'])
    const r = await apply(path, [{ op: 'shift', seconds: 1 }])
    expect(r.json()).toMatchObject({ code: 'invalid_file' })
    expect(new Uint8Array(readFileSync(path))).toEqual(bytes)
    const vtt = join(tempDir(), 'ru.vtt')
    expect(await codes(['convert', path, '--to', 'vtt', '--out', vtt])).toContain(
      'encoding_doubtful',
    )
  })

  it('checks, and fails a script when asked', async () => {
    const path = file(VTT.replace('00:03.000', '00:04.500'))
    const r = await run(['subtitles', 'check', path, '--fail-on', 'warning', '--json'])
    expect(r.code).toBe(5)
    expect(r.json().detail.issues).toEqual([
      {
        id: 'W1',
        code: 'cue_overlap',
        level: 'warning',
        path: 'cue 1 (1 s)',
        message: 'the next cue starts 500 ms before this one ends',
        cue: 1,
      },
    ])
  })

  it('refuses what is no subtitle file', async () => {
    const r = await run(['subtitles', 'read', file('Dear all,\n', 'letter.txt'), '--json'])
    expect(r.json().code).toBe('invalid_file')
  })

  it('convert knows every format of the package', () => {
    expect(SUBTITLES).toEqual([...SUBTITLE_FORMATS])
  })
})

describe('subtitle tools over MCP', () => {
  let ctx: McpContext
  let client: Client
  let dir: string
  beforeAll(async () => {
    dir = tempDir()
    const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
    ctx = createContext({ cwd: dir, env, log: () => {} })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'subtitles', version: '0' })
    await client.connect(b)
  })
  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })
  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const [first] = r.content as { text?: string }[]
    return { isError: r.isError === true, json: JSON.parse(first?.text ?? '{}') }
  }

  it('subtitles_apply, subtitles_read and subtitles_check run the command', async () => {
    const path = join(dir, 'talk.srt')
    const made = await call('subtitles_apply', {
      file: path,
      ops: [
        { op: 'addCue', start: 1, end: 3, text: 'One' },
        { op: 'addCue', start: 2, end: 4, text: 'Two' },
      ],
    })
    expect(made.isError).toBe(false)
    const read = await call('subtitles_read', { file: path, from: 2 })
    expect(read.json.detail.content).toEqual([
      { id: 2, start: 2, end: 4, text: 'Two', charsPerSecond: 2 },
    ])
    const check = await call('subtitles_check', { file: path })
    expect(check.json.detail.counts).toEqual({ error: 0, warning: 1, info: 0 })
  })
})
