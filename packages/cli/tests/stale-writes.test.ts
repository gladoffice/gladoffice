// SPDX-License-Identifier: Apache-2.0
// A file changed on disk between a command's read and its write is never replaced
// (docs/spec/agent-connector.md, A file changed since it was read), and the MCP server runs
// the edits of one file one after another.
import { copyFileSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { gladdocFolderFormat } from '@gladoffice/gladdoc'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { readInput, resolveOutput, withWrites, writeChecked } from '../src/fs'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { readFolderInput, writePackageFolder } from '../src/package-folder'
import { defaultRegistry } from '../src/cli'
import { resolveTools } from '../src/mcp/tools'
import { deckAs, makeWorkbook, run, tempDir, writeMinimalPdf } from './helpers'

const DOCX = resolve(__dirname, '../../../fixtures/docs/02-lists.docx')

/** runs once while the next Office file is made ready to be written, after it was read */
const repair = vi.hoisted(() => ({ during: undefined as (() => void) | undefined }))
vi.mock('@gladoffice/ooxml-repair', async (original) => {
  const real = await original<typeof import('@gladoffice/ooxml-repair')>()
  return {
    ...real,
    repairPackage: async (...args: Parameters<typeof real.repairPackage>) => {
      const hook = repair.during
      repair.during = undefined
      hook?.()
      return real.repairPackage(...args)
    },
  }
})
afterEach(() => {
  repair.during = undefined
})

const staged = (dir: string) => readdirSync(dir).filter((name) => name.endsWith('.tmp'))

describe('a file changed since it was read', () => {
  it('an edit of a file another program saved meanwhile is refused as stale and writes nothing', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setCell', sheet: 'Sales', address: 'B2', value: 9 }]))
    repair.during = () => writeFileSync(book, 'saved by Excel')
    const r = await run(['sheet', 'apply', book, '--ops', ops, '--json'])
    expect(r.code).toBe(2)
    expect(r.json()).toMatchObject({ status: 'error', code: 'stale', exit_code: 2 })
    expect(r.json().message).toContain('was changed on disk by another program since it was read')
    expect(readFileSync(book, 'utf8')).toBe('saved by Excel')
    expect(staged(dir)).toEqual([])
  })

  it('a docx, a cleaned file and a file deleted meanwhile are refused too', async () => {
    const dir = tempDir()
    const doc = join(dir, 'a.docx')
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setDocumentInfo', title: 'New' }]))
    for (const argv of [
      ['docs', 'apply', doc, '--ops', ops],
      ['clean', doc, '--remove', 'all'],
    ]) {
      copyFileSync(DOCX, doc)
      repair.during = () => writeFileSync(doc, 'theirs')
      expect((await run([...argv, '--json'])).json().code, argv[0]).toBe('stale')
      expect(readFileSync(doc, 'utf8')).toBe('theirs')
    }
    copyFileSync(DOCX, doc)
    repair.during = () => rmSync(doc)
    const gone = (await run(['docs', 'apply', doc, '--ops', ops, '--json'])).json()
    expect(gone).toMatchObject({ code: 'stale', message: expect.stringContaining('was deleted') })
    expect(existsSync(doc)).toBe(false)
    // deleted before the command settled where it writes: not made anew either
    copyFileSync(DOCX, doc)
    await withWrites(async () => {
      readInput(doc)
      rmSync(doc)
      const output = resolveOutput(undefined, { cwd: dir, env: process.env }, { fallback: doc })
      await expect(writeChecked(output, 'mine')).rejects.toMatchObject({ reason: 'stale' })
    })
    expect(existsSync(doc)).toBe(false)
  })

  it('a file saved again unchanged, another --out and a second write are no conflict', async () => {
    const dir = tempDir()
    const env = { ...process.env, GLADOFFICE_HOME: dir }
    const file = join(dir, 'a.txt')
    const other = join(dir, 'b.txt')
    writeFileSync(file, 'read')
    writeFileSync(other, 'old')
    await withWrites(async () => {
      readInput(file)
      writeFileSync(file, 'read')
      await writeChecked(file, 'first', { env })
      await writeChecked(file, 'second', { env })
      writeFileSync(file, 'theirs')
      await writeChecked(other, 'copy', { env })
    })
    expect(readFileSync(file, 'utf8')).toBe('theirs')
    expect(readFileSync(other, 'utf8')).toBe('copy')
  })

  it('a package folder one of whose files changed since it was read is not written at all', async () => {
    const dir = tempDir()
    const folder = join(dir, 'lists.gladdoc')
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    await withWrites(async () => {
      const entries = await readFolderInput(folder, gladdocFolderFormat)
      const text = join(
        folder,
        [...entries.keys()].find((name) => name.endsWith('.gdt'))!,
      )
      const theirs = `${readFileSync(text, 'utf8')}\n`
      writeFileSync(text, theirs)
      // only a file the other program left alone changes here
      const mimetype = new TextEncoder().encode('application/vnd.gladoffice.document+zip\n')
      const before = readFileSync(join(folder, 'mimetype'))
      const mine = new Map(entries).set('mimetype', mimetype)
      await expect(
        writePackageFolder(folder, mine, undefined, gladdocFolderFormat),
      ).rejects.toMatchObject({ reason: 'stale' })
      expect(readFileSync(text, 'utf8')).toBe(theirs)
      expect(readFileSync(join(folder, 'mimetype'))).toEqual(before)
    })
  })
})

describe('the fingerprint a read gives', () => {
  const json = async (...argv: string[]) => (await run([...argv, '--json'])).json()
  /** a file of the kind `command` edits, and an op that changes it */
  const KINDS: Record<string, (dir: string) => Promise<{ file: string; op: object }>> = {
    docs: async (dir) => {
      const file = join(dir, 'a.docx')
      copyFileSync(DOCX, file)
      return { file, op: { op: 'setDocumentInfo', title: 'New' } }
    },
    sheet: async (dir) => ({
      file: await makeWorkbook(dir),
      op: { op: 'setCell', sheet: 'Sales', address: 'B2', value: 9 },
    }),
    slides: async (dir) => ({
      file: deckAs('pptx', dir),
      op: { op: 'duplicateSlide', target: { slide: 0 } },
    }),
    pdf: async (dir) => ({
      file: writeMinimalPdf(join(dir, 'a.pdf')),
      op: { op: 'pdf_pages_rotate', pages: [1], quarterTurns: 1 },
    }),
    design: async (dir) => {
      const file = join(dir, 'a.glad')
      await run(['design', 'create', '--blank', '794x1123', '--out', file])
      return { file, op: { op: 'addElement', page: 0, element: { type: 'text', text: 'New' } } }
    },
  }

  it.each(Object.keys(KINDS))(
    '%s apply takes the file its read named and refuses another version of it',
    async (command) => {
      const dir = tempDir()
      const { file, op } = await KINDS[command]!(dir)
      const ops = join(dir, 'ops.json')
      // a sheet's new info is read back from the file just written, which is no conflict
      const info = command === 'pdf' ? [] : [{ op: 'setDocumentInfo', title: 'New' }]
      writeFileSync(ops, JSON.stringify([op, ...info]))
      const { fingerprint } = (await json(command, 'read', file)).detail
      expect(fingerprint).toMatch(/^[0-9a-f]{16}$/)
      const apply = [command, 'apply', file, '--ops', ops, '--fingerprint', fingerprint]
      expect(await json(...apply)).toMatchObject({ status: 'ok' })
      // the edit itself made another version of the file
      const now = readFileSync(file)
      expect(await json(...apply)).toMatchObject({
        code: 'stale',
        exit_code: 2,
        message: expect.stringContaining('has changed since the read that gave this fingerprint'),
      })
      expect(readFileSync(file)).toEqual(now)
      const next = (await json(command, 'read', file)).detail.fingerprint
      expect(next).not.toBe(fingerprint)
    },
  )

  it('names a .gladdoc and a .gladsheet file, and a folder has none', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const forms: [string, string, string][] = [
      ['docs', DOCX, 'a.gladdoc'],
      ['sheet', book, 'b.gladsheet'],
    ]
    for (const [command, from, name] of forms) {
      const file = join(dir, name)
      expect((await run(['convert', from, file])).code).toBe(0)
      expect((await json(command, 'read', file)).detail.fingerprint, name).toMatch(/^[0-9a-f]{16}$/)
    }
    const folder = join(dir, 'c.gladdoc')
    expect((await run(['convert', DOCX, `${folder}/`])).code).toBe(0)
    expect((await json('docs', 'read', folder)).detail).not.toHaveProperty('fingerprint')
    const ops = join(dir, 'ops.json')
    writeFileSync(ops, JSON.stringify([{ op: 'setDocumentInfo', title: 'New' }]))
    expect(
      await json('docs', 'apply', folder, '--ops', ops, '--fingerprint', '0123456789abcdef'),
    ).toMatchObject({
      code: 'invalid_argument',
      message: 'c.gladdoc is a folder, which has no fingerprint',
    })
  })

  it('is an argument of the five MCP tools that edit such a file', async () => {
    const dir = tempDir()
    const { file, op } = await KINDS.docs!(dir)
    const { call, close } = await connected(dir)
    try {
      const { fingerprint } = (await call('docs_read', { file })).detail
      expect((await call('docs_apply', { file, ops: [op], fingerprint })).status).toBe('ok')
      expect((await call('docs_apply', { file, ops: [op], fingerprint })).code).toBe('stale')
      const tools = resolveTools(defaultRegistry())
      for (const kind of Object.keys(KINDS))
        expect(
          tools.find((tool) => tool.name === `${kind}_apply`)?.params.map((param) => param.key),
          kind,
        ).toContain('fingerprint')
    } finally {
      await close()
    }
  })
})

/** an MCP client of a server working in `dir` */
async function connected(dir: string) {
  const env = { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' }
  const ctx = createContext({ cwd: dir, env, log: () => {} })
  const server = await createMcpServer(ctx)
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'parallel', version: '0' })
  await client.connect(b)
  return {
    call: async (name: string, args: Record<string, unknown>, signal?: AbortSignal) => {
      const r = await client.callTool({ name, arguments: args }, undefined, { signal })
      return JSON.parse((r.content as { text: string }[])[0]!.text)
    },
    close: async () => {
      await client.close()
      disposeContext(ctx)
    },
  }
}

describe('parallel MCP edits', () => {
  it('parallel edits of one file over MCP run one after another, so none is lost', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const doc = join(dir, 'a.docx')
    copyFileSync(DOCX, doc)
    const { call, close } = await connected(dir)
    try {
      const cell = (address: string, value: number) => [
        { op: 'setCell', sheet: 'Sales', address, value },
      ]
      const after = (text: string) => [
        { op: 'insertContent', afterBlockIndex: 0, html: `<p>${text}</p>` },
      ]
      const done = await Promise.all([
        call('sheet_apply', { file: book, ops: cell('B2', 11) }),
        // the same file by another spelling
        call('sheet_apply', { file: 'book.xlsx', ops: cell('B3', 12) }),
        call('docs_apply', { file: doc, ops: after('first edit') }),
        call('docs_apply', { file: doc, ops: after('second edit') }),
        // a refused call does not hold up the next
        call('docs_apply', { file: doc, ops: [{ op: 'nope' }] }),
        call('docs_apply', { file: doc, ops: after('third edit') }),
      ])
      expect(done.map((r) => r.status)).toEqual(['ok', 'ok', 'ok', 'ok', 'error', 'ok'])
      const rows = (await call('sheet_read', { file: book, sheet: 'Sales' })).detail.rows
      expect([rows[1][1], rows[2][1]]).toEqual([11, 12])
      const text = JSON.stringify((await call('docs_read', { file: doc, full: true })).detail)
      for (const edit of ['first edit', 'second edit', 'third edit']) expect(text).toContain(edit)
    } finally {
      await close()
    }
  })

  it('a call the client cancelled while it waited for its turn writes nothing', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const { call, close } = await connected(dir)
    try {
      const cell = (address: string, value: number) => ({
        file: book,
        ops: [{ op: 'setCell', sheet: 'Sales', address, value }],
      })
      const rows = async () =>
        (await call('sheet_read', { file: book, sheet: 'Sales' })).detail.rows as unknown[][]
      const before = (await rows())[2]![1]
      const stop = new AbortController()
      // cancelled while the first edit is being written
      repair.during = () => stop.abort()
      const first = call('sheet_apply', cell('B2', 11))
      const second = call('sheet_apply', cell('B3', 12), stop.signal)
      await expect(second).rejects.toThrow()
      expect((await first).status).toBe('ok')
      expect((await call('sheet_apply', cell('C2', 13))).status).toBe('ok')
      const after = await rows()
      expect([after[1]![1], after[2]![1]]).toEqual([11, before])
    } finally {
      await close()
    }
  })

  it('an edit that waited behind another of the same file warns that its numbers may be old', async () => {
    const dir = tempDir()
    const doc = join(dir, 'a.docx')
    copyFileSync(DOCX, doc)
    const { call, close } = await connected(dir)
    try {
      const remove = (index: number) => ({
        file: doc,
        ops: [{ op: 'deleteBlocks', target: { blockIndexes: [index] } }],
      })
      const done = await Promise.all([
        // a refused call changes nothing for the next
        call('docs_apply', { file: doc, ops: [{ op: 'nope' }] }),
        call('docs_apply', remove(1)),
        call('docs_apply', remove(3)),
      ])
      const codes = done.map((r) => (r.warnings ?? []).map((w: { code: string }) => w.code))
      expect(codes).toEqual([[], [], ['edited_meanwhile']])
      const later = await call('docs_apply', remove(1))
      expect(later.warnings).toBeUndefined()
    } finally {
      await close()
    }
  })
})
