// SPDX-License-Identifier: Apache-2.0
// Two readers open one workbook: the page's (JSZip behind the zip gate) and the Rust engine. An
// archive they could read as two different workbooks is refused by the gate, and the engine
// goes by the central directory (docs/spec/quality.md, Malformed files).
import { assertZipInflatesWithinLimits } from '@gladoffice/zip-gate'
import JSZip from 'jszip'
import { describe, expect, it } from 'vitest'
import { XlsxTestEngine } from './xlsx-wasm-engine'

const PART = 'xl/one.xml'

/** A stored archive; every name is as long as PART, so a header can be renamed in place. */
async function archive(parts: [name: string, text: string][]): Promise<Buffer> {
  const zip = new JSZip()
  for (const [name, text] of parts) zip.file(name, text, { createFolders: false })
  return zip.generateAsync({ type: 'nodebuffer', compression: 'STORE' })
}

/** Renames the `nth` header that says `from`: the local ones come first, then the central. */
function rename(zip: Buffer, from: string, to: string, nth: number): Buffer {
  let at = zip.indexOf(from)
  for (let i = 0; i < nth; i++) at = zip.indexOf(from, at + 1)
  zip.write(to, at, 'latin1')
  return zip
}

/** `second`, readable where it lies behind `first`; its end record's comment is one byte short. */
async function appended(first: string, second: string): Promise<Buffer> {
  const [head, tail] = await Promise.all([archive([[PART, first]]), archive([[PART, second]])])
  const end = tail.length - 22
  const directory = tail.readUInt32LE(end + 16)
  tail.writeUInt32LE(head.length, directory + 42)
  tail.writeUInt32LE(directory + head.length, end + 16)
  tail.writeUInt16LE(1, end + 20)
  head.writeUInt16LE(tail.length, head.length - 2)
  return Buffer.concat([head, tail])
}

const engineReads = async (zip: Buffer, name: string) => {
  const { readEntries } = await new XlsxTestEngine().archive()
  return Buffer.from((await readEntries(zip, [name]))[0]!.bytes).toString()
}

describe('one archive, two readers', () => {
  it('a part whose two headers name it differently is refused by the gate; the engine reads the central name', async () => {
    const zip = rename(await archive([[PART, 'shown']]), PART, 'xl/two.xml', 0)
    await expect(assertZipInflatesWithinLimits(zip)).rejects.toThrow(/differs from its central/)
    expect(await engineReads(zip, PART)).toBe('shown')
    await expect(engineReads(zip, 'xl/two.xml')).rejects.toThrow()
  })

  it('two parts of one name read alike', async () => {
    const zip = await archive([
      [PART, 'first'],
      ['xl/two.xml', 'last'],
    ])
    rename(zip, 'xl/two.xml', PART, 0)
    rename(zip, 'xl/two.xml', PART, 0)
    await assertZipInflatesWithinLimits(zip)
    expect(await (await JSZip.loadAsync(zip)).file(PART)!.async('text')).toBe('last')
    expect(await engineReads(zip, PART)).toBe('last')
  })

  it('an archive hidden behind another one is refused by the gate', async () => {
    const zip = await appended('outer', 'inner')
    await expect(assertZipInflatesWithinLimits(zip)).rejects.toThrow(/comment/)
    expect(await engineReads(zip, PART)).toBe('outer')
  })
})
