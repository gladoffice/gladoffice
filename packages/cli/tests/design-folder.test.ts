// SPDX-License-Identifier: Apache-2.0
// The .glad folder form from the CLI (docs/spec/ai.md, The folder form;
// docs/spec/editors/design.md, The folder form): pack, unpack, and every design command
// taking a folder where it takes a .glad, writing back in the form it read.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { isGladPackage } from '@gladoffice/platform/zip-head'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { openDesign } from '../src/formats/design-render'
import { readGladFile, run, tempDir } from './helpers'

const PNG = 'data:image/png;base64,iVBORw0KGgo='

/** a design with a picture, made by `design create` and `design apply` */
async function made(dir: string, name = 'made.glad'): Promise<string> {
  const out = join(dir, name)
  const r = await run(['design', 'create', '--blank', '800x600', '--kind', 'design', '--out', out])
  expect(r.code, r.stdout).toBe(0)
  const ops = join(dir, 'ops.json')
  writeFileSync(
    ops,
    JSON.stringify([
      { op: 'addElement', page: 0, element: { type: 'image', id: 'pic', src: PNG } },
    ]),
  )
  const a = await run(['design', 'apply', out, '--ops', ops, '--json'])
  expect(a.code, a.stdout).toBe(0)
  return out
}

const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, encoding: 'utf8' })
    .filter((name) => statSync(join(dir, name)).isFile())
    .map((name) => name.replaceAll('\\', '/'))
    .sort()

async function unpacked(dir: string): Promise<{ file: string; folder: string }> {
  const file = await made(dir)
  const folder = join(dir, 'made-folder.glad')
  const r = await run(['design', 'unpack', file, folder, '--json'])
  expect(r.code, r.stdout).toBe(0)
  return { file, folder }
}

describe('design pack and unpack', () => {
  it('pack and unpack round-trip to the same bytes', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    expect(files(folder)).toEqual([
      'document.json',
      'kind',
      expect.stringMatching(/^media\/[0-9a-f]{16}\.png$/),
      'mimetype',
    ])
    const packed = join(dir, 'packed.glad')
    const r = await run(['design', 'pack', folder, packed, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(Buffer.compare(readFileSync(packed), readFileSync(file))).toBe(0)
  })

  it('pack refuses a folder without the mimetype file', async () => {
    const dir = tempDir()
    const folder = join(dir, 'plain')
    mkdirSync(folder)
    writeFileSync(join(folder, 'document.json'), '{}')
    const out = join(dir, 'out.glad')
    const r = await run(['design', 'pack', folder, out, '--json'])
    expect(r.code).not.toBe(0)
    expect(r.json().message).toContain('mimetype')
    expect(existsSync(out)).toBe(false)
  })

  it('pack refuses an existing output without --force', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    const r = await run(['design', 'pack', folder, file, '--json'])
    expect(r.json()).toMatchObject({ code: 'output_exists' })
    expect((await run(['design', 'pack', folder, file, '--force', '--json'])).code).toBe(0)
  })

  it('unpack refuses a folder that holds other files', async () => {
    const dir = tempDir()
    const file = await made(dir)
    const folder = join(dir, 'busy')
    mkdirSync(folder)
    writeFileSync(join(folder, 'notes.txt'), 'mine')
    const r = await run(['design', 'unpack', file, folder, '--json'])
    expect(r.code).not.toBe(0)
    expect(r.json()).toMatchObject({ code: 'output_exists' })
    expect(files(folder)).toEqual(['notes.txt'])
  })

  it('unpack updates a .glad folder in place and keeps its dot-files', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    writeFileSync(join(folder, '.gitattributes'), 'kept')
    const ops = join(dir, 'rm.json')
    writeFileSync(ops, JSON.stringify([{ op: 'removeElement', id: 'pic' }]))
    expect((await run(['design', 'apply', file, '--ops', ops, '--json'])).code).toBe(0)
    const r = await run(['design', 'unpack', file, folder, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(files(folder)).toEqual(['.gitattributes', 'document.json', 'kind', 'mimetype'])
  })

  it('pack and unpack refuse a broken document and write nothing', async () => {
    const dir = tempDir()
    const { folder } = await unpacked(dir)
    writeFileSync(join(folder, 'document.json'), '{"schema": 4, "pages": "no"')
    const out = join(dir, 'broken.glad')
    const p = await run(['design', 'pack', folder, out, '--json'])
    expect(p.json()).toMatchObject({ code: 'invalid_file' })
    expect(existsSync(out)).toBe(false)
    const notGlad = join(dir, 'not.glad')
    writeFileSync(notGlad, 'not a zip')
    const target = join(dir, 'never')
    const u = await run(['design', 'unpack', notGlad, target, '--json'])
    expect(u.json()).toMatchObject({ code: 'invalid_file' })
    expect(existsSync(target)).toBe(false)
  })
})

describe('the design commands take a .glad folder', () => {
  it('design read, check and info take a .glad folder', async () => {
    const dir = tempDir()
    const { folder } = await unpacked(dir)
    const read = await run(['design', 'read', folder, '--json'])
    expect(read.code, read.stdout).toBe(0)
    expect(JSON.stringify(read.json().detail)).toContain('"pic"')
    const check = await run(['design', 'check', folder, '--json'])
    expect(check.json().detail.issues.filter((i: { code: string }) => i.code === 'parse')).toEqual(
      [],
    )
    const info = await run(['info', folder, '--json'])
    expect(info.code, info.stdout).toBe(0)
    expect(info.json().detail).toMatchObject({ format: 'glad' })
  })

  it('a folder whose name does not end in .glad is a design by its mimetype', async () => {
    const dir = tempDir()
    const file = await made(dir)
    const folder = join(dir, 'work')
    expect((await run(['design', 'unpack', file, folder])).code).toBe(0)
    expect((await run(['design', 'read', folder, '--json'])).code).toBe(0)
  })

  it('design apply on a folder writes the folder back as a folder', async () => {
    const dir = tempDir()
    const { folder } = await unpacked(dir)
    writeFileSync(join(folder, '.gitattributes'), '* text\n')
    const before = readFileSync(join(folder, 'kind'))
    const ops = join(dir, 'page.json')
    writeFileSync(ops, JSON.stringify([{ op: 'addPage' }]))
    const r = await run(['design', 'apply', folder, '--ops', ops, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(statSync(folder).isDirectory()).toBe(true)
    expect(readFileSync(join(folder, '.gitattributes'), 'utf8')).toBe('* text\n')
    expect(Buffer.compare(readFileSync(join(folder, 'kind')), before)).toBe(0)
    const doc = JSON.parse(readFileSync(join(folder, 'document.json'), 'utf8'))
    expect(doc.pages).toHaveLength(2)
  })

  it('design apply --out to a new path writes a folder from a folder and a file from a file', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    const ops = join(dir, 'page.json')
    writeFileSync(ops, JSON.stringify([{ op: 'addPage' }]))
    const fromFolder = join(dir, 'copy-of-folder.glad')
    expect((await run(['design', 'apply', folder, '--ops', ops, '--out', fromFolder])).code).toBe(0)
    expect(statSync(fromFolder).isDirectory()).toBe(true)
    const fromFile = join(dir, 'copy-of-file.glad')
    expect((await run(['design', 'apply', file, '--ops', ops, '--out', fromFile])).code).toBe(0)
    expect(isGladPackage(new Uint8Array(readFileSync(fromFile)))).toBe(true)
    expect((await readGladFile(fromFile)).pages).toHaveLength(2)
  })

  it('render opens a .glad folder as its design', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    const [a, b] = await Promise.all([openDesign(folder), openDesign(file)])
    expect(a).toEqual(b)
  })

  it('the MCP design tools take a .glad folder and keep it a folder', async () => {
    const dir = tempDir()
    const { folder } = await unpacked(dir)
    const ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'folder', version: '0' })
    await client.connect(b)
    try {
      const call = async (name: string, args: Record<string, unknown>) => {
        const r = await client.callTool({ name, arguments: args })
        const text =
          (r.content as { type: string; text?: string }[]).find((c) => c.type === 'text')?.text ??
          ''
        expect(r.isError, `${name}: ${text.slice(0, 600)}`).not.toBe(true)
        return JSON.parse(text)
      }
      expect(JSON.stringify((await call('design_read', { file: folder })).detail)).toContain(
        '"pic"',
      )
      await call('design_apply', { file: folder, ops: [{ op: 'addPage' }] })
      await call('design_check', { file: folder })
      expect(statSync(folder).isDirectory()).toBe(true)
      expect(JSON.parse(readFileSync(join(folder, 'document.json'), 'utf8')).pages).toHaveLength(2)
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })
})
