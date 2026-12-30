// SPDX-License-Identifier: Apache-2.0
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir, writeMinimalPdf } from './helpers'

// the editor's PDF without a browser: the test checks what render asks the editor for
const officePdf = vi.hoisted(() => vi.fn())
vi.mock('../src/exports/office', async (original) => ({
  ...(await original<typeof import('../src/exports/office')>()),
  officePdf,
}))

it('render passes on what the editor said of an office file, from the command line and over MCP', async () => {
  const dir = tempDir()
  const pdf = readFileSync(writeMinimalPdf(join(dir, 'page.pdf')))
  const said = 'Some charts or pictures were not ready and are missing from the PDF; export again.'
  officePdf.mockResolvedValue({ bytes: pdf, notes: [said] })
  const book = join(dir, 'book.xlsx')
  writeFileSync(book, 'PK')
  const told = [expect.objectContaining({ code: 'editor_notice', message: said })]
  const drawn = await run(['render', book, '--out', join(dir, 'shots'), '--json'])
  expect(drawn.code, drawn.stdout + drawn.stderr).toBe(0)
  expect(drawn.json().warnings).toEqual(told)

  const ctx = createContext({
    cwd: dir,
    env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
    log: () => {},
  })
  const server = await createMcpServer(ctx, { registry: defaultRegistry() })
  const [a, b] = InMemoryTransport.createLinkedPair()
  await server.connect(a)
  const client = new Client({ name: 'render', version: '0' })
  await client.connect(b)
  try {
    const r = await client.callTool({
      name: 'render',
      arguments: { file: 'book.xlsx', out: 'mcp' },
    })
    const text = (r.content as { type: string; text?: string }[])[0]!.text!
    expect(r.isError, text).not.toBe(true)
    expect(JSON.parse(text).warnings).toEqual(told)
  } finally {
    await client.close()
    disposeContext(ctx)
  }
}, 180_000)

describe('render --markup (docs/spec/docs-pdf-export.md, Markup)', () => {
  it("render passes --markup to a Word file's PDF and refuses it elsewhere", async () => {
    const dir = tempDir()
    const pdf = readFileSync(writeMinimalPdf(join(dir, 'page.pdf')))
    officePdf.mockResolvedValue({ bytes: pdf, notes: [] })
    const docx = join(dir, 'report.docx')
    writeFileSync(docx, 'PK')
    const out = join(dir, 'shots')

    expect((await run(['render', docx, '--out', out, '--markup', 'none', '--json'])).code).toBe(0)
    expect(officePdf.mock.lastCall?.[2]).toEqual({ markup: 'none' })
    expect((await run(['render', docx, '--out', out, '--json'])).code).toBe(0)
    expect(officePdf.mock.lastCall?.[2]).toEqual({ markup: 'all' })

    const calls = officePdf.mock.calls.length
    const wrong = await run(['render', docx, '--out', out, '--markup', 'some', '--json'])
    expect(wrong.code).toBe(1)
    expect(wrong.json().message).toContain('--markup some')
    const book = join(dir, 'book.xlsx')
    writeFileSync(book, 'PK')
    const sheet = await run(['render', book, '--out', out, '--markup', 'none', '--json'])
    expect(sheet.code).toBe(1)
    expect(sheet.json().message).toContain('a .docx takes all or none')
    expect(officePdf.mock.calls.length).toBe(calls)
  }, 180_000)

  it('convert refuses --markup for a file that is not a .docx', async () => {
    const dir = tempDir()
    const deck = join(dir, 'deck.pptx')
    // enough of a package to pass the file check, which comes first
    writeFileSync(deck, zipSync({ 'ppt/presentation.xml': strToU8('<p:presentation/>') }))
    const converted = await run([
      'convert',
      deck,
      '--to',
      'pdf',
      '--out',
      join(dir, 'deck.pdf'),
      '--markup',
      'none',
      '--json',
    ])
    expect(converted.code, converted.stdout + converted.stderr).toBe(1)
    expect(converted.json().message).toContain('a .docx takes all or none')
  }, 60_000)
})
