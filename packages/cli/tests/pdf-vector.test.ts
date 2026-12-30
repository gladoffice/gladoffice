// SPDX-License-Identifier: Apache-2.0
// `convert x.ai --to svg` (docs/spec/svg-editor.md, Import of .ai and PDF); the working
// route is in conversion-matrix.test.ts
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js'
import { describe, expect, it } from 'vitest'
import { defaultRegistry } from '../src/cli'
import { createContext, disposeContext } from '../src/mcp/run'
import { createMcpServer } from '../src/mcp/server'
import { run, tempDir } from './helpers'

const MATRIX_PDF = resolve(__dirname, '../../../e2e/fixtures/conversion-matrix/matrix.pdf')

async function noPdfContentAi(path: string): Promise<void> {
  const lib = await import('pdf-lib')
  const doc = await lib.PDFDocument.create()
  const font = await doc.embedFont(lib.StandardFonts.Helvetica)
  doc
    .addPage([400, 100])
    .drawText('This is an Adobe Illustrator File that was saved without PDF Content.', {
      x: 10,
      y: 50,
      size: 8,
      font,
    })
  writeFileSync(path, await doc.save())
}

describe('convert .ai and PDF to SVG', () => {
  it('--pages picks the page an SVG holds', async () => {
    const dir = tempDir()
    const out = join(dir, 'second.svg')
    const r = await run([
      'convert',
      MATRIX_PDF,
      '--to',
      'svg',
      '--pages',
      '2',
      '--out',
      out,
      '--json',
    ])
    expect(r.code).toBe(0)
    expect(r.json().detail).toMatchObject({ page: 2, pages: 2 })
    expect(readFileSync(out, 'utf8')).toContain('Second Page')
  })

  it('a page range or a missing page is refused', async () => {
    const dir = tempDir()
    expect(
      (
        await run([
          'convert',
          MATRIX_PDF,
          '--to',
          'svg',
          '--pages',
          '1-2',
          '--out',
          join(dir, 'a.svg'),
        ])
      ).code,
    ).not.toBe(0)
    expect(
      (
        await run([
          'convert',
          MATRIX_PDF,
          '--to',
          'svg',
          '--pages',
          '9',
          '--out',
          join(dir, 'b.svg'),
        ])
      ).code,
    ).not.toBe(0)
  })

  it('an .ai saved without PDF content asks to re-save it with Create PDF Compatible File', async () => {
    const dir = tempDir()
    const ai = join(dir, 'old.ai')
    await noPdfContentAi(ai)
    const r = await run(['convert', ai, '--to', 'svg', '--json'])
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('Create PDF Compatible File')
  })

  it('a PostScript .ai is refused with its reason', async () => {
    const dir = tempDir()
    const ai = join(dir, 'old.ai')
    writeFileSync(ai, '%!PS-Adobe-3.0\n%%Creator: Adobe Illustrator(R) 8.0\n')
    const r = await run(['convert', ai, '--to', 'svg', '--json'])
    expect(r.code).not.toBe(0)
    expect(r.stdout + r.stderr).toContain('PostScript')
  })

  it('an .ai with PDF content converts like its PDF', async () => {
    const dir = tempDir()
    const ai = join(dir, 'art.ai')
    copyFileSync(MATRIX_PDF, ai)
    const r = await run(['convert', ai, '--to', 'svg', '--out', join(dir, 'art.svg')])
    expect(r.code).toBe(0)
    expect(readFileSync(join(dir, 'art.svg'), 'utf8')).toContain('Conversion Matrix')
  })

  it("MCP's convert turns an .ai into SVG", async () => {
    const dir = tempDir()
    const ai = join(dir, 'art.ai')
    copyFileSync(MATRIX_PDF, ai)
    const ctx = createContext({
      cwd: dir,
      env: { ...process.env, GLADOFFICE_AUDIT_LOG: 'off' },
      log: () => {},
    })
    const server = await createMcpServer(ctx, { registry: defaultRegistry() })
    const [a, b] = InMemoryTransport.createLinkedPair()
    await server.connect(a)
    const client = new Client({ name: 'pdf-vector', version: '0' })
    await client.connect(b)
    try {
      const r = await client.callTool({ name: 'convert', arguments: { file: ai, to: 'svg' } })
      expect(r.isError).not.toBe(true)
      expect(readFileSync(join(dir, 'art.svg'), 'utf8')).toContain('<svg')
    } finally {
      await client.close()
      disposeContext(ctx)
    }
  })
})
