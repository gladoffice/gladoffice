// SPDX-License-Identifier: Apache-2.0
// The MCP tools' parameter conventions (docs/spec/agent-editors.md, Tool and parameter
// names): snake_case keys, inline values under the bare name and paths under <name>_file or
// <name>_dir, integers with their real minimum, and descriptions in MCP terms.
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, throttled, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { envelopeArgumentErrors } from '../src/mcp/strict'
import { buildArgv, resolveTools } from '../src/mcp/tools'
import { commandHelp } from '../src/registry'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { run, tempDir } from './helpers'

interface Prop {
  type?: string
  enum?: string[]
  minimum?: number
  maximum?: number
  description?: string
}
type Listed = Map<string, { description: string; props: Record<string, Prop>; readOnly: boolean }>

describe('mcp tool parameters', () => {
  let ctx: McpContext
  let client: Client
  let tools: Listed

  beforeAll(async () => {
    ctx = createContext({
      cwd: tempDir(),
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, {
      registry: defaultRegistry(),
      libraries: { templates: true, music: true, pictures: true },
    })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'params', version: '0' })
    await client.connect(b)
    tools = new Map(
      (await client.listTools()).tools.map((t) => [
        t.name,
        {
          description: t.description ?? '',
          props: (t.inputSchema.properties ?? {}) as Record<string, Prop>,
          readOnly: t.annotations?.readOnlyHint === true,
        },
      ]),
    )
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const prop = (tool: string, key: string) => tools.get(tool)?.props[key]

  it('names every parameter in snake_case; a path to a spec or outline ends in _file or _dir', () => {
    for (const [name, tool] of tools) {
      if (name.startsWith('live_')) continue
      for (const key of Object.keys(tool.props)) expect(key, name).toMatch(/^[a-z][a-z0-9_]*$/)
    }
    for (const t of resolveTools(defaultRegistry()))
      for (const p of t.params)
        if (p.option === 'spec' || p.option === 'outline')
          expect(p.kind === 'string' ? p.key : 'inline', `${t.name}.${p.key}`).toMatch(
            /^(inline|\w+_(file|dir))$/,
          )
    expect(prop('create_pptx', 'design_md')).toBeDefined()
    expect(prop('create_pptx', 'outline_file')).toBeDefined()
    expect(prop('slides_replace', 'spec_file')).toBeDefined()
    expect(prop('slides_check', 'outline_file')).toBeDefined()
    expect(prop('design_create', 'design_md')).toBeDefined()
    expect(prop('design_apply_template', 'template')).toBeDefined()
    expect(prop('design_apply_template', 'sample_content')).toBeDefined()
    expect(prop('design_write', 'template')).toBeDefined()
    expect(prop('image_read', 'part')?.enum).toContain('layers')
  })

  it('types integers with their minimum: 1 for a 1-based number or a count', () => {
    expect(prop('text_read', 'max_lines')).toMatchObject({ type: 'integer', minimum: 1 })
    expect(prop('pdf_read', 'page')).toMatchObject({ type: 'integer', minimum: 1 })
    expect(prop('music_harmonize', 'bar')).toMatchObject({ type: 'integer', minimum: 1 })
    expect(prop('design_apply_template', 'template_page')).toMatchObject({
      type: 'integer',
      minimum: 1,
    })
    expect(prop('design_apply_template', 'page')).toMatchObject({ type: 'integer' })
    expect(prop('music_harmonize', 'voice')).toMatchObject({ minimum: 1, maximum: 8 })
    expect(prop('design_templates', 'limit')).toMatchObject({ type: 'integer', minimum: 1 })
    expect(prop('render', 'cols')).toMatchObject({ type: 'integer', minimum: 1 })
    expect(prop('slides_read', 'slide')).toMatchObject({ type: 'integer', minimum: 0 })
    expect(prop('ebook_read', 'offset')).toMatchObject({ type: 'integer', minimum: 0 })
  })

  it('cols of sheet_read are column letters, as --cols takes them', () => {
    expect(prop('sheet_read', 'cols')).toMatchObject({ type: 'string' })
    const read = resolveTools(defaultRegistry()).find((t) => t.name === 'sheet_read')!
    expect(buildArgv(read, { file: 'a.xlsx', cols: 'A,C,E:G' }).argv).toEqual(
      expect.arrayContaining(['--cols', 'A,C,E:G']),
    )
  })

  it('a value that looks like a switch never becomes one', () => {
    const convert = resolveTools(defaultRegistry()).find((t) => t.name === 'convert')!
    // code runs only with run_code: true, never from a file named like the switch
    expect(() => buildArgv(convert, { files: ['a.glad', '--run-code'], to: 'mp4' })).toThrow(
      '--run-code starts with "-"',
    )
    expect(buildArgv(convert, { files: ['a.glad'], to: 'mp4', out: '--run-code' }).argv).toEqual([
      'convert',
      'a.glad',
      '--to',
      'mp4',
      '--out=--run-code',
    ])
  })

  it('convert and render run code only with run_code: true', () => {
    const tools = resolveTools(defaultRegistry())
    for (const [name, base] of [
      ['convert', { file: 'a.glad', to: 'mp4' }],
      ['render', { file: 'a.glad', out: 'shots' }],
    ] as const) {
      const tool = tools.find((t) => t.name === name)!
      expect(prop(name, 'run_code'), name).toMatchObject({ type: 'boolean' })
      expect(buildArgv(tool, { ...base, run_code: true }).argv, name).toContain('--run-code')
      for (const off of [{}, { run_code: false }])
        expect(
          buildArgv(tool, { ...base, ...off }).argv.some((a) => a.includes('run-code')),
          name,
        ).toBe(false)
    }
  })

  it('convert takes an image quality as an integer and a video quality by name', () => {
    expect(prop('convert', 'quality')).toMatchObject({ type: 'integer', minimum: 1, maximum: 100 })
    expect(prop('convert', 'video_quality')?.enum).toEqual(['medium', 'high', 'very-high'])
    const convert = resolveTools(defaultRegistry()).find((t) => t.name === 'convert')!
    expect(buildArgv(convert, { file: 'a.glad', to: 'mp4', video_quality: 'high' }).argv).toEqual([
      'convert',
      'a.glad',
      '--to',
      'mp4',
      '--quality',
      'high',
    ])
  })

  it('merge says what an unresolved placeholder does with on_missing', () => {
    expect(prop('merge', 'on_missing')?.enum).toEqual(['keep', 'error'])
    expect(prop('merge', 'strict')).toBeUndefined()
  })

  it('a missing required parameter is the invalid_argument envelope', async () => {
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args })
      expect(r.isError, name).toBe(true)
      const text = (r.content as { text: string }[])[0]!.text
      expect(text).not.toContain('-32602')
      return { json: JSON.parse(text), structured: r.structuredContent }
    }
    const missing = await call('design_write', { file: 'x.glad' })
    expect(missing.json).toMatchObject({
      status: 'error',
      tool: 'design_write',
      code: 'invalid_argument',
    })
    expect(missing.json.message).toContain('`pages`')
    expect(missing.structured).toEqual(missing.json)
    const wrong = await call('design_apply_template', { file: 'x.glad', template: 3 })
    expect(wrong.json).toMatchObject({ code: 'invalid_argument', tool: 'design_apply_template' })
    expect(wrong.json.message).toContain('`template`')
    // a misnamed parameter is still unknown_parameter, as for convert
    const typo = await call('design_apply_template', { file: 'x.glad', template_id: 'a' })
    expect(typo.json).toMatchObject({
      code: 'unknown_parameter',
      detail: { unknown: ['template_id'] },
    })
  })

  it('mcp progress is throttled to one notification a second, the last one always', () => {
    let clock = 0
    const sent: number[] = []
    const progress = throttled(
      (_unit, done) => sent.push(done),
      1000,
      () => clock,
    )
    for (let done = 1; done <= 40; done++) {
      clock = done * 100
      progress('frame', done, 40)
    }
    expect(sent).toEqual([1, 11, 21, 31, 40])
  })

  it('every apply describes its mode', () => {
    const applies = [...tools.keys()].filter((n) => n.endsWith('_apply'))
    expect(applies.length).toBeGreaterThanOrEqual(10)
    for (const name of applies) expect(prop(name, 'mode')?.description, name).toMatch(/best-effort/)
  })

  it('describes parameters in MCP terms: no flags, no "(required)", no other verb\'s clause', () => {
    for (const [name, tool] of tools) {
      if (name.startsWith('live_')) continue
      for (const [key, p] of Object.entries(tool.props)) {
        const text = p.description ?? ''
        expect(text, `${name}.${key}`).not.toMatch(/(^|[\s(])--[a-z]/)
        expect(text, `${name}.${key}`).not.toContain('(required)')
        expect(text, `${name}.${key}`).not.toMatch(/\bexit \d/)
        expect(text, `${name}.${key}`).not.toMatch(/; (create|open|render|replace)(\/\w+)?: /)
      }
    }
  })

  it('the in-place writers take dry_run; design write --dry-run leaves the file alone', async () => {
    for (const name of ['slides_replace', 'design_apply_template', 'design_write'])
      expect(prop(name, 'dry_run')?.type, name).toBe('boolean')
    const dir = tempDir()
    const file = join(dir, 'site.glad')
    const made = await run([
      'design',
      'create',
      '--blank',
      '1920x1080',
      '--kind',
      'deck',
      '--out',
      file,
    ])
    expect(made.code).toBe(0)
    const before = readFileSync(file)
    const content = join(dir, 'content.json')
    writeFileSync(content, JSON.stringify([{ role: 'cover', title: 'Hello' }]))
    const template = 'presentation-alberta-living-ornament-g7026'
    const r = await run([
      'design',
      'write',
      file,
      '--content',
      content,
      '--template',
      template,
      '--dry-run',
      '--json',
    ])
    expect(r.code, r.stdout).toBe(0)
    expect(r.json().detail.dry_run).toBe(true)
    expect(r.json().summary).toMatch(/^dry run: would write \d+ slide\(s\) to site\.glad\b/)
    expect(r.json().summary).not.toMatch(/\bwrote\b/)
    expect(readFileSync(file)).toEqual(before)
  })

  it('public help and tool texts name no repository path, internal package or build step', () => {
    const leak = /checkout|repository|bun run|packages\/|stylepick|docs\/spec|\batomic\b/i
    for (const [name, tool] of tools) {
      expect(tool.description, name).not.toMatch(leak)
      for (const [key, p] of Object.entries(tool.props))
        expect(p.description ?? '', `${name}.${key}`).not.toMatch(leak)
    }
    for (const def of defaultRegistry().list()) {
      // `publish --github` commits to the user's own repository and has to name it
      const help = commandHelp(def).replaceAll(def.name === 'publish' ? 'repository' : '\0', '')
      expect(help, def.name).not.toMatch(/checkout|repository|bun run|packages\/|docs\/spec/i)
    }
  })

  it('marks every tool that writes a file as not read-only', () => {
    for (const name of ['render', 'music_render', 'audio_render', 'design_check'])
      expect(tools.get(name)?.readOnly, name).toBe(false)
    for (const name of ['docs_read', 'slides_read', 'design_templates', 'music_harmonize'])
      expect(tools.get(name)?.readOnly, name).toBe(true)
  })
})

it('refuses to start when the SDK no longer has the call steps it overrides', () => {
  const server = { validateToolInput: async () => undefined }
  expect(() => envelopeArgumentErrors(server as never)).toThrow(/executeToolHandler/)
})
