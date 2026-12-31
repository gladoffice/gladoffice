// SPDX-License-Identifier: Apache-2.0
// The public result and error envelope, the error code → exit code table, `unavailable`,
// and the API version with the installation's features (docs/spec/agent-connector.md,
// Results and errors; API version and features).
import { readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { API_VERSION } from '../src/api-version'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext, type McpContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { CliError, EXIT, EXIT_CODES } from '../src/result'
import { run, tempDir } from './helpers'

// an installation without a template, picture or music library, and no download of one
vi.mock('../src/resources', async (original) => ({
  ...(await original<typeof import('../src/resources')>()),
  templatesDir: () => null,
  pictureLibrary: () => null,
  musicLibraryDir: () => null,
}))

const SPEC = resolve(__dirname, '../../../docs/spec/agent-connector.md')
const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off', GLADOFFICE_LIBRARY_SITE: 'off' }
const registry = defaultRegistry(false, true)
const cli = (argv: string[], cwd: string) => run([...argv, '--json'], { cwd, env, registry })

/** the spec's code → exit table: `| 1 usage | `a`, `b` |` */
function specTable(): Record<string, number> {
  const table: Record<string, number> = {}
  for (const m of readFileSync(SPEC, 'utf8').matchAll(/^\| (\d) [a-z]+ +\| (.+?) *\|$/gm))
    for (const code of m[2]!.matchAll(/`([a-z_]+)`/g)) table[code[1]!] = Number(m[1])
  return table
}

describe('error codes and exit codes', () => {
  it('every error code has one exit code and the spec table lists them all', () => {
    expect(specTable()).toEqual(EXIT_CODES)
    // the code decides the exit code, whatever the thrower passed
    expect(new CliError(EXIT.file, 'x', undefined, { reason: 'invalid_argument' }).exitCode).toBe(
      EXIT.usage,
    )
    expect(new CliError(EXIT.usage, 'x', undefined, { reason: 'resource_limit' }).exitCode).toBe(
      EXIT.file,
    )
    const bare = new CliError(EXIT.conversion, 'x')
    expect([bare.code, bare.exitCode]).toEqual(['conversion_failed', EXIT.conversion])
    expect(EXIT_CODES.unavailable).toBe(4)
  })

  it('the CLI error envelope names the command path, the code and the exit code', async () => {
    const dir = tempDir()
    const r = await cli(['text', 'read', join(dir, 'missing.txt')], dir)
    expect(r.code).toBe(2)
    const j = r.json()
    expect(Object.keys(j)).toEqual(['status', 'tool', 'code', 'exit_code', 'message'])
    expect(j).toMatchObject({
      status: 'error',
      tool: 'text read',
      code: 'file_not_found',
      exit_code: 2,
    })
    const help = await cli(['design', 'apply-template', join(dir, 'missing.glad')], dir)
    expect(help.json().tool).toBe('design apply-template')
  })

  it("a dry run's retry note says nothing was written", async () => {
    const dir = tempDir()
    writeFileSync(join(dir, 'a.txt'), 'one\ntwo\n')
    writeFileSync(
      join(dir, 'ops.json'),
      JSON.stringify([
        { op: 'replaceText', find: 'one', replace: '1' },
        { op: 'replaceText', find: 'absent', replace: 'x' },
      ]),
    )
    const r = await cli(
      ['text', 'apply', 'a.txt', '--ops', 'ops.json', '--dry-run', '--mode', 'best-effort'],
      dir,
    )
    expect(r.code, r.stdout).toBe(0)
    const { status, detail } = r.json()
    expect(status).toBe('partial')
    expect(detail.retry.note).toContain('writes nothing')
    expect(detail.retry.note).not.toContain('written, so')
    expect(detail.failures[0]).toMatchObject({ index: 1, op: 'replaceText' })
    expect(Object.keys(detail.failures[0])).toEqual(expect.arrayContaining(['code', 'message']))
    expect(detail.failures[0]).not.toHaveProperty('error')
    expect(detail.failures[0]).not.toHaveProperty('reason')
    // the human answer says partial first
    const human = await run(
      ['text', 'apply', 'a.txt', '--ops', 'ops.json', '--dry-run', '--mode', 'best-effort'],
      { cwd: dir, env, registry },
    )
    expect(human.stdout).toMatch(/^partial: /)
  })

  it('prose next steps are detail.hint and detail.next is only a number', async () => {
    const dir = tempDir()
    const r = await cli(['svg', 'create', '--out', 'a.svg', '--width', '10', '--height', '10'], dir)
    expect(r.code, r.stdout).toBe(0)
    expect(typeof r.json().detail.hint).toBe('string')
    expect(r.json().detail).not.toHaveProperty('next')
  })

  it('a missing library answers unavailable with what it needs', async () => {
    const dir = tempDir()
    const pictures = await cli(['design', 'pictures', 'cats'], dir)
    expect(pictures.code).toBe(4)
    expect(pictures.json()).toMatchObject({
      code: 'unavailable',
      exit_code: 4,
      detail: { needs: 'library:pictures' },
    })
    const music = await cli(['music', 'search', 'waltz'], dir)
    expect(music.code).toBe(4)
    expect(music.json().detail.needs).toBe('library:music')
    const template = await cli(
      ['design', 'create', '--template', 'some-template', '--out', 'a.glad'],
      dir,
    )
    expect(template.code).toBe(4)
    expect(template.json().detail.needs).toBe('library:templates')
  })
})

describe('api version and features', () => {
  it('version json gives the api version and the features', async () => {
    const r = await run(['--version', '--json'], { env, registry })
    expect(r.code).toBe(0)
    const j = r.json()
    expect(j).toMatchObject({ status: 'ok', api: API_VERSION, features: { addons: [] } })
    expect(j.features.libraries).toMatchObject({ templates: false, pictures: false, music: false })
    expect(typeof j.features.browser).toBe('boolean')
    expect((await run(['--version'], { env, registry })).stdout).toMatch(
      new RegExp(`^gladoffice \\S+ \\(API ${API_VERSION}\\)$`),
    )
  })

  it('guide without arguments names the api version and the features', async () => {
    const r = await cli(['guide'], tempDir())
    expect(r.code).toBe(0)
    expect(r.json().summary.split('\n')[0]).toMatch(new RegExp(`^API ${API_VERSION}; `))
    expect(r.json().summary.split('\n')[0]).toContain('libraries: ')
    expect(r.json().detail).toMatchObject({ api: API_VERSION, features: { addons: [] } })
  })
})

describe('mcp envelope', () => {
  let ctx: McpContext
  let client: Client
  let dir: string

  beforeAll(async () => {
    dir = tempDir()
    ctx = createContext({ cwd: dir, env, log: () => {} })
    const server = await createMcpServer(ctx, { registry })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    client = new Client({ name: 'envelope', version: '0' })
    await client.connect(b)
  })

  afterAll(async () => {
    await client.close()
    disposeContext(ctx)
  })

  const call = async (name: string, args: Record<string, unknown>) => {
    const r = await client.callTool({ name, arguments: args })
    const content = r.content as { type: string; text?: string }[]
    return { r, content, envelope: JSON.parse(content[0]!.text!) }
  }

  it('MCP initialize carries the api version and the features', () => {
    const own = client.getServerCapabilities()?.experimental?.gladoffice as
      { api: number; features: { libraries: Record<string, boolean>; svg: boolean } } | undefined
    expect(own?.api).toBe(API_VERSION)
    expect(own?.features).toMatchObject({ svg: true, model3d: false })
    expect(own?.features.libraries).toMatchObject({
      templates: false,
      pictures: false,
      music: false,
    })
  })

  it('the MCP envelope names the tool, comes first and is the structured content', async () => {
    const { r, envelope } = await call('text_read', { file: join(dir, 'missing.txt') })
    expect(r.isError).toBe(true)
    expect(envelope).toMatchObject({
      status: 'error',
      tool: 'text_read',
      code: 'file_not_found',
      exit_code: 2,
    })
    expect(r.structuredContent).toEqual(envelope)
    // an MCP-side refusal is the same envelope
    const refused = await call('text_read', { file: 'a.txt', flie: 'b' })
    expect(refused.envelope).toMatchObject({
      tool: 'text_read',
      code: 'unknown_parameter',
      exit_code: 1,
    })
  })

  it('a partial batch keeps the envelope first and its failures say code and message', async () => {
    writeFileSync(join(dir, 'b.txt'), 'one\ntwo\n')
    const { r, content, envelope } = await call('text_apply', {
      file: join(dir, 'b.txt'),
      ops: [
        { op: 'replaceText', find: 'one', replace: '1' },
        { op: 'replaceText', find: 'absent', replace: 'x' },
      ],
      mode: 'best-effort',
    })
    expect(r.isError).toBeFalsy()
    expect(envelope).toMatchObject({ status: 'partial', tool: 'text_apply' })
    expect(r.structuredContent).toEqual(envelope)
    expect(envelope.detail.failures[0]).toMatchObject({ index: 1, code: expect.any(String) })
    expect(typeof envelope.detail.failures[0].message).toBe('string')
    expect(content[1]!.text).toMatch(/^partial: 1 of 2 ops applied/)
  })
})
