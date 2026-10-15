// SPDX-License-Identifier: Apache-2.0
import JSZip from 'jszip'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { MAX_ENTRY_BYTES } from '@gladoffice/xlsx-wasm'
import { browserEntrySource } from '../src/web/archive-source'
import { XlsxTestEngine } from './xlsx-wasm-engine'

const engine = new XlsxTestEngine()
afterAll(() => engine.stop())

async function workbook(): Promise<Uint8Array> {
  const zip = new JSZip()
  zip.file('[Content_Types].xml', '<Types/>')
  zip.file('_rels/.rels', '<Relationships/>')
  zip.file('xl/workbook.xml', '<workbook/>')
  zip.file('xl/worksheets/sheet1.xml', `<worksheet>${'<row/>'.repeat(60_000)}</worksheet>`)
  zip.file('xl/media/image1.png', new Uint8Array([1, 2, 3]))
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' })
}

describe('browser entry source', () => {
  it('the first part read brings the small parts along', async () => {
    const archive = await engine.archive()
    const readEntries = vi.fn(archive.readEntries)
    const source = await browserEntrySource({ ...archive, readEntries }, await workbook())

    expect(await source.readText('xl/workbook.xml')).toBe('<workbook/>')
    expect(await source.readText('_rels/.rels')).toBe('<Relationships/>')
    expect(await source.readText('[Content_Types].xml')).toBe('<Types/>')
    expect(readEntries).toHaveBeenCalledTimes(1)
    // Large parts and binary media are read only on request.
    const [, names] = readEntries.mock.calls[0]!
    expect(names).not.toContain('xl/worksheets/sheet1.xml')
    expect(names).not.toContain('xl/media/image1.png')
    expect(await source.readText('xl/worksheets/sheet1.xml')).toMatch(/^<worksheet><row\/>/)
    expect(readEntries).toHaveBeenCalledTimes(2)
  })

  it("whole-part reads above the engine's allocation limit are refused", async () => {
    const archive = await engine.archive()
    const manifest = [
      { name: 'xl/small.xml', crc32: 0, compressedSize: 1, uncompressedSize: MAX_ENTRY_BYTES },
      { name: 'xl/big.xml', crc32: 0, compressedSize: 1, uncompressedSize: MAX_ENTRY_BYTES + 1 },
    ]
    const source = await browserEntrySource(
      { ...archive, archiveManifest: async () => manifest },
      new Uint8Array(),
    )
    expect(await source.canPatch?.('xl/small.xml')).toBe(true)
    expect(await source.canPatch?.('xl/big.xml')).toBe(false)
    await expect(source.readText('xl/big.xml')).rejects.toThrow('too large to edit')
  })
})
