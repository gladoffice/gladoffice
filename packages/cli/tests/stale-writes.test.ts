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
import { makeWorkbook, run, tempDir } from './helpers'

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

describe('parallel MCP edits', () => {
  it('parallel edits of one file over MCP run one after another, so none is lost', async () => {
    const dir = tempDir()
    const book = await makeWorkbook(dir)
    const doc = join(dir, 'a.docx')
    copyFileSync(DOCX, doc)
    const ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx)
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'parallel', version: '0' })
    await client.connect(b)
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args })
      return JSON.parse((r.content as { text: string }[])[0]!.text)
    }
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
      await client.close()
      disposeContext(ctx)
    }
  })
})
