// SPDX-License-Identifier: Apache-2.0
// The .glad folder form from the CLI (docs/spec/ai.md, The folder form;
// docs/spec/editors/design.md, The folder form): pack, unpack, and every design command
// taking a folder where it takes a .glad, writing back in the form it read.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { execFileSync } from 'node:child_process'
import { zipSync } from 'fflate'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { GLAD_MIMETYPE, isGladPackage } from '@gladoffice/platform/zip-head'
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
  it('pack then unpack is byte-identical with the pages/ files', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    expect(files(folder)).toEqual([
      'document.json',
      'kind',
      expect.stringMatching(/^media\/[0-9a-f]{16}\.png$/),
      'mimetype',
      expect.stringMatching(/^pages\/[A-Za-z0-9_-]+\.json$/),
    ])
    const packed = join(dir, 'packed.glad')
    const r = await run(['design', 'pack', folder, packed, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(Buffer.compare(readFileSync(packed), readFileSync(file))).toBe(0)
    // and back: the packed file unpacks to the same files with the same bytes
    const again = join(dir, 'again.glad')
    expect((await run(['design', 'unpack', packed, again])).code).toBe(0)
    expect(files(again)).toEqual(files(folder))
    for (const name of files(folder))
      expect(
        Buffer.compare(readFileSync(join(again, name)), readFileSync(join(folder, name))),
        name,
      ).toBe(0)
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
    expect(files(folder)).toEqual([
      '.gitattributes',
      'document.json',
      'kind',
      'mimetype',
      expect.stringMatching(/^pages\//),
    ])
  })

  it('unpack keeps a file the previous design does not list (notes.txt beside a .glad)', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    writeFileSync(join(folder, 'notes.txt'), 'mine')
    const ops = join(dir, 'rm.json')
    writeFileSync(ops, JSON.stringify([{ op: 'removeElement', id: 'pic' }]))
    expect((await run(['design', 'apply', file, '--ops', ops, '--json'])).code).toBe(0)
    const r = await run(['design', 'unpack', file, folder, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(files(folder)).toEqual([
      'document.json',
      'kind',
      'mimetype',
      'notes.txt',
      expect.stringMatching(/^pages\//),
    ])
    expect(readFileSync(join(folder, 'notes.txt'), 'utf-8')).toBe('mine')
  })

  it.skipIf(process.platform === 'win32')(
    'unpack probes a destination whose mimetype is a FIFO without waiting for a writer',
    async () => {
      const dir = tempDir()
      const file = await made(dir)
      const folder = join(dir, 'dest.glad')
      mkdirSync(folder)
      execFileSync('mkfifo', [join(folder, 'mimetype')])
      const r = await run(['design', 'unpack', file, folder, '--json'])
      // not a .glad folder, and not empty: refused, at once
      expect(r.code).not.toBe(0)
      expect(r.stdout).toMatch(/holds other files/)
    },
    30_000,
  )

  it('unpack run again after a save that stopped is refused: save under another name', async () => {
    const dir = tempDir()
    const { file, folder } = await unpacked(dir)
    // the new manifest was written, the removal of a stale page was not: the reader refuses
    // the unlisted page, so the previous manifest owns nothing
    const page = files(folder).find((n) => n.startsWith('pages/'))!
    writeFileSync(join(folder, 'pages', 'stale.json'), readFileSync(join(folder, page)))
    const before = files(folder)
    const refused = await run(['design', 'unpack', file, folder, '--json'])
    expect(refused.code).not.toBe(0)
    expect(refused.stdout).toMatch(/save under another name/)
    expect(files(folder)).toEqual(before)
  })

  it('pack and unpack refuse a broken document and write nothing', async () => {
    const dir = tempDir()
    const { folder } = await unpacked(dir)
    writeFileSync(join(folder, 'document.json'), '{"schema": 6, "pages": "no"')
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

/** every file of a folder with its bytes and modification time */
const snapshot = (folder: string) =>
  files(folder).map((name) => [
    name,
    readFileSync(join(folder, name)).toString('base64'),
    statSync(join(folder, name)).mtimeMs,
  ])

/**
 * A hand-written schema 6 folder (docs/spec/editors/design.md, The .glad file): document.json
 * with the page order, and the one page in pages/p1.json.
 */
function handWritten(
  dir: string,
  page: Record<string, unknown>,
  more: Record<string, unknown> = {},
): string {
  const folder = join(dir, 'hand.glad')
  mkdirSync(join(folder, 'pages'), { recursive: true })
  writeFileSync(join(folder, 'mimetype'), GLAD_MIMETYPE)
  writeFileSync(
    join(folder, 'document.json'),
    JSON.stringify({ schema: 6, name: 'Hand', width: 400, height: 300, pages: ['p1'], ...more }),
  )
  writeFileSync(join(folder, 'pages', 'p1.json'), JSON.stringify({ id: 'p1', ...page }))
  return folder
}

const TEXT = { id: 't1', type: 'text', x: 20, y: 20, width: 200, height: 60, text: 'Hi' }

describe('schema 6 from the CLI', () => {
  it('design check warns about an unknown element', async () => {
    const dir = tempDir()
    const source = handWritten(dir, { elements: [{ ...TEXT, type: 'hologram', future: 42 }] })
    const file = join(dir, 'future.glad')
    expect((await run(['design', 'pack', source, file])).code).toBe(0)
    const check = await run(['design', 'check', file, '--json'])
    expect(check.code, check.stdout).toBe(0)
    expect(check.json().detail.issues).toContainEqual(
      expect.objectContaining({
        level: 'warning',
        code: 'unknown_element',
        path: 'page 0',
        message: expect.stringMatching(/t1.*hologram.*newer GladOffice/),
      }),
    )
    const read = await run(['design', 'read', file, '--json'])
    expect(read.json().detail.pages[0].elements[0]).toMatchObject({
      id: 't1',
      type: 'unknown',
      originalType: 'hologram',
    })
  })

  it('check warns on reset values', async () => {
    const dir = tempDir()
    const folder = handWritten(dir, {
      elements: [{ ...TEXT, fontSize: 'huge', opacity: 7, color: 42 }],
    })
    const r = await run(['design', 'check', folder, '--json'])
    const resets = r.json().detail.issues.filter((i: { code: string }) => i.code === 'value_reset')
    expect(resets.map((i: { message: string }) => i.message)).toEqual(
      expect.arrayContaining([
        'pages/p1.json: elements[0].fontSize: "huge" was reset to 24',
        'pages/p1.json: elements[0].opacity: 7 was reset to 1',
        'pages/p1.json: elements[0].color: 42 was reset to "#000000"',
      ]),
    )
    for (const issue of resets) expect(issue).toMatchObject({ level: 'warning', path: 'page 0' })
    // read names them too, as one warning
    const read = await run(['design', 'read', folder, '--json'])
    expect(read.json().warnings).toEqual([
      expect.objectContaining({ code: 'value_reset', message: expect.stringContaining('3 ') }),
    ])
  })

  it('check warns on a newer minor and an in-place write is refused while --out works', async () => {
    const dir = tempDir()
    const folder = handWritten(
      dir,
      { elements: [{ ...TEXT, sparkle: 3 }] },
      { minor: 1, slideTimeline: [] },
    )
    const check = await run(['design', 'check', folder, '--json'])
    const newer = check.json().detail.issues.find((i: { code: string }) => i.code === 'newer_minor')
    expect(newer).toMatchObject({ level: 'warning', path: 'document' })
    expect(newer.message).toContain('schema 6.1; this version reads 6.0')
    expect(newer.message).toContain('document.json: slideTimeline')
    expect(newer.message).toContain('pages/p1.json: elements[0].sparkle')
    for (const argv of [
      ['design', 'read', folder, '--json'],
      ['info', folder, '--json'],
    ]) {
      const r = await run(argv)
      expect(r.code, r.stdout).toBe(0)
      expect(r.json().warnings.map((w: { code: string }) => w.code)).toContain('newer_minor')
    }
    const before = snapshot(folder)
    const ops = join(dir, 'page.json')
    writeFileSync(ops, JSON.stringify([{ op: 'addPage' }]))
    const content = join(dir, 'content.json')
    writeFileSync(content, JSON.stringify({ pages: [{ role: 'title', title: 'Hello' }] }))
    for (const argv of [
      ['design', 'apply', folder, '--ops', ops, '--json'],
      ['design', 'apply', folder, '--ops', ops, '--out', folder, '--force', '--json'],
      ['design', 'write', folder, '--content', content, '--json'],
    ]) {
      const r = await run(argv)
      expect(r.json(), argv.join(' ')).toMatchObject({ code: 'unsupported' })
      expect(r.json().suggestion).toContain('--out')
    }
    expect(snapshot(folder)).toEqual(before)
    const out = join(dir, 'copy.glad')
    const r = await run(['design', 'apply', folder, '--ops', ops, '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    // a folder from a folder, written as schema 6.0: no minor, the dropped fields gone
    const written = JSON.parse(readFileSync(join(out, 'document.json'), 'utf8'))
    expect(written).toMatchObject({ schema: 6 })
    expect(written).not.toHaveProperty('minor')
    expect(written).not.toHaveProperty('slideTimeline')
    expect(written.pages).toHaveLength(2)
    const again = await run(['design', 'check', out, '--json'])
    expect(again.json().detail.issues.map((i: { code: string }) => i.code)).not.toContain(
      'newer_minor',
    )
  })

  it('apply-template and a packed newer-minor .glad are refused in place too, and nothing is written over them', async () => {
    // ai.md, a newer minor: apply, apply-template and write never write it back where read
    const dir = tempDir()
    // an empty page: a template is laid over it (a design with content is refused for that)
    const folder = handWritten(dir, { elements: [] }, { minor: 1, slideTimeline: [] })
    // `design pack` refuses fields it does not know, so the newer app's packed file is zipped
    // here as it would write it: the mimetype first and stored
    const packed = join(dir, 'packed.glad')
    const entry = (name: string) => new Uint8Array(readFileSync(join(folder, name)))
    writeFileSync(
      packed,
      zipSync({
        mimetype: [entry('mimetype'), { level: 0 }],
        'document.json': entry('document.json'),
        'pages/p1.json': entry('pages/p1.json'),
      }),
    )
    expect(isGladPackage(readFileSync(packed))).toBe(true)
    const read = await run(['design', 'read', packed, '--json'])
    expect(read.code, read.stdout).toBe(0)
    expect(read.json().warnings.map((w: { code: string }) => w.code)).toContain('newer_minor')
    const ops = join(dir, 'page.json')
    writeFileSync(ops, JSON.stringify([{ op: 'addPage' }]))
    const content = join(dir, 'content.json')
    writeFileSync(content, JSON.stringify({ pages: [{ role: 'title', title: 'Hello' }] }))
    const deck = 'presentation-alberta-living-ornament-g7026'
    const before = snapshot(folder)
    const packedBefore = readFileSync(packed)
    for (const target of [folder, packed])
      for (const argv of [
        ['design', 'apply-template', target, '--template', deck, '--json'],
        ['design', 'apply-template', target, '--template', deck, '--template-page', '1', '--json'],
        [
          'design',
          'apply-template',
          target,
          '--template',
          deck,
          '--out',
          target,
          '--force',
          '--json',
        ],
        ...(target === packed
          ? [
              ['design', 'apply', target, '--ops', ops, '--json'],
              ['design', 'apply', target, '--ops', ops, '--out', target, '--force', '--json'],
              ['design', 'write', target, '--content', content, '--template', deck, '--json'],
            ]
          : []),
      ]) {
        const r = await run(argv)
        expect(r.json(), `${argv.join(' ')}: ${r.stdout}`).toMatchObject({ code: 'unsupported' })
        expect(r.json().suggestion, argv.join(' ')).toContain('--out')
      }
    expect(snapshot(folder)).toEqual(before)
    expect(readFileSync(packed).equals(packedBefore)).toBe(true)
    // written elsewhere it is a schema 6.0 file
    const out = join(dir, 'copy.glad')
    const r = await run(['design', 'apply', packed, '--ops', ops, '--out', out, '--json'])
    expect(r.code, r.stdout).toBe(0)
    const check = await run(['design', 'check', out, '--json'])
    expect(check.json().detail.issues.map((i: { code: string }) => i.code)).not.toContain(
      'newer_minor',
    )
  })

  it('a renamed folder is written back unchanged: the name is never the folder name', async () => {
    const dir = tempDir()
    const { folder } = await unpacked(dir)
    const name = (await run(['design', 'read', folder, '--json'])).json().detail.name
    const renamed = join(dir, 'Another name.glad')
    renameSync(folder, renamed)
    const before = snapshot(renamed)
    const ops = join(dir, 'same.json')
    writeFileSync(ops, JSON.stringify([{ op: 'updateElement', id: 'pic', set: { opacity: 1 } }]))
    const r = await run(['design', 'apply', renamed, '--ops', ops, '--json'])
    expect(r.code, r.stdout).toBe(0)
    expect(snapshot(renamed)).toEqual(before)
    expect((await run(['design', 'read', renamed, '--json'])).json().detail.name).toBe(name)
  })
})
