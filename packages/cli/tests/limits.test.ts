// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { writeZip } from '@gladoffice/docx-engine/zip-splice'
import { readSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { DOCX_ZIP_LIMITS } from '@gladoffice/docx-engine'
import { PPTX_ZIP_LIMITS } from '@gladoffice/pptx-engine'
import { XLSX_ZIP_LIMITS } from '@gladoffice/xlsx-gateway/gateway/xlsx-gateway'
import {
  assertPackageWithinLimits,
  PACKAGE_LIMITS,
  readZipDirectory,
  MAX_COMPRESSION_RATIO,
} from '../src/limits'
import { run, tempDir } from './helpers'

const REPO = resolve(__dirname, '../../..')
const DOCX = join(REPO, 'apps/docs/tests/pagination-corpus/docx/01-simple-english.docx')

interface Declared {
  name: string
  method?: number
  compressed?: number
  uncompressed?: number
}

/** A zip whose central directory declares whatever sizes the test wants; entries carry no data. */
function rawZip(entries: Declared[], zip64 = false): Buffer {
  const locals: Buffer[] = []
  const centrals: Buffer[] = []
  let offset = 0
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8')
    const local = Buffer.alloc(30 + name.length)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(e.method ?? 0, 8)
    local.writeUInt16LE(name.length, 26)
    name.copy(local, 30)
    const central = Buffer.alloc(46 + name.length)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(e.method ?? 0, 10)
    central.writeUInt32LE(e.compressed ?? 0, 20)
    central.writeUInt32LE(e.uncompressed ?? 0, 24)
    central.writeUInt16LE(name.length, 28)
    central.writeUInt32LE(offset, 42)
    name.copy(central, 46)
    locals.push(local)
    centrals.push(central)
    offset += local.length
  }
  const cd = Buffer.concat(centrals)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  if (zip64) {
    const rec = Buffer.alloc(56)
    rec.writeUInt32LE(0x06064b50, 0)
    rec.writeBigUInt64LE(44n, 4)
    rec.writeBigUInt64LE(BigInt(entries.length), 24)
    rec.writeBigUInt64LE(BigInt(entries.length), 32)
    rec.writeBigUInt64LE(BigInt(cd.length), 40)
    rec.writeBigUInt64LE(BigInt(offset), 48)
    const loc = Buffer.alloc(20)
    loc.writeUInt32LE(0x07064b50, 0)
    loc.writeBigUInt64LE(BigInt(offset + cd.length), 8)
    loc.writeUInt32LE(1, 16)
    eocd.writeUInt16LE(0xffff, 8)
    eocd.writeUInt16LE(0xffff, 10)
    eocd.writeUInt32LE(0xffffffff, 12)
    eocd.writeUInt32LE(0xffffffff, 16)
    return Buffer.concat([...locals, cd, rec, loc, eocd])
  }
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(cd.length, 12)
  eocd.writeUInt32LE(offset, 16)
  return Buffer.concat([...locals, cd, eocd])
}

function file(name: string, bytes: Buffer): string {
  const path = join(tempDir(), name)
  writeFileSync(path, bytes)
  return path
}

const MB = 1024 * 1024

describe('package limits', () => {
  it('the CLI refuses a directory with a nonzero declaration before inflating parts', async () => {
    const path = file(
      'folder.docx',
      rawZip([
        { name: 'word/document.xml', method: 8 },
        { name: 'word/', uncompressed: 1 },
      ]),
    )
    const result = (await run(['info', path, '--json'])).json()
    expect(result).toMatchObject({ code: 'resource_limit', detail: { entry: 'word/', limit: 0 } })
  })

  it('reads declared sizes from the central directory, zip64 included', () => {
    const entries = [
      { name: 'word/document.xml', compressed: 10, uncompressed: 100 },
      { name: 'word/media/', compressed: 0, uncompressed: 0 },
    ]
    const expected = {
      count: 2,
      entries: [{ name: 'word/document.xml', csize: 10, usize: 100 }],
    }
    expect(readZipDirectory(file('a.docx', rawZip(entries)))).toMatchObject(expected)
    expect(readZipDirectory(file('b.docx', rawZip(entries, true)))).toMatchObject(expected)
    expect(readZipDirectory(file('c.docx', Buffer.from('not a zip')))).toBeNull()
  })

  it('refuses entries that escape the package', async () => {
    const path = file(
      'escape.docx',
      rawZip([{ name: '../evil.xml' }, { name: 'word/document.xml' }]),
    )
    const r = (await run(['info', path, '--json'])).json()
    expect(r, r.message).toMatchObject({ status: 'error', exit_code: 2, code: 'resource_limit' })
    expect(r.detail.entry).toBe('../evil.xml')
  })

  it('refuses too many parts without reading the directory', async () => {
    const entries = Array.from({ length: 10001 }, (_, i) => ({ name: `p/${i}.xml` }))
    const many = file('many.xlsx', rawZip(entries))
    expect(() => readZipDirectory(many)).toThrow(/10001 parts exceeds the 10000 limit/)
    const r = (await run(['sheet', 'read', many, '--json'])).json()
    expect(r, r.message).toMatchObject({ code: 'resource_limit' })
    expect(r.detail).toMatchObject({ entries: 10001, limit: 10000 })

    const hostile = rawZip([{ name: 'a.xml' }], true)
    hostile.writeBigUInt64LE(50_000_000n, hostile.length - 22 - 20 - 56 + 32)
    expect(() => readZipDirectory(file('hostile.pptx', hostile))).toThrow(/differ from the total/)
  })

  it('refuses a zip64 locator whose record is missing', async () => {
    const bomb = rawZip([{ name: 'word/document.xml', compressed: 1024, uncompressed: 200 * MB }])
    const fakeLocator = Buffer.alloc(20)
    fakeLocator.writeUInt32LE(0x07064b50, 0)
    fakeLocator.writeBigUInt64LE(BigInt(bomb.length + 4096), 8)
    const crafted = Buffer.concat([
      bomb.subarray(0, bomb.length - 22),
      fakeLocator,
      bomb.subarray(-22),
    ])
    const r = (await run(['docs', 'read', file('fake64.docx', crafted), '--json'])).json()
    expect(r, r.message).toMatchObject({ code: 'invalid_file' })
  })

  it('refuses a zip64 locator when the end record has no overflow sentinel', async () => {
    // A valid zip64 record pointing at an innocent one-entry directory sits in front of a
    // plain end record pointing elsewhere. The shared reader refuses the ambiguous layout.
    const bomb = rawZip([{ name: 'word/document.xml', compressed: 1024, uncompressed: 200 * MB }])
    const body = bomb.subarray(0, bomb.length - 22)
    const innocent = rawZip([{ name: 'a.xml' }])
    const innocentCd = innocent.subarray(35, 35 + 51)
    const rec = Buffer.alloc(56)
    rec.writeUInt32LE(0x06064b50, 0)
    rec.writeBigUInt64LE(44n, 4)
    rec.writeBigUInt64LE(1n, 24)
    rec.writeBigUInt64LE(1n, 32)
    rec.writeBigUInt64LE(BigInt(innocentCd.length), 40)
    rec.writeBigUInt64LE(BigInt(body.length), 48)
    const loc = Buffer.alloc(20)
    loc.writeUInt32LE(0x07064b50, 0)
    loc.writeBigUInt64LE(BigInt(body.length + innocentCd.length), 8)
    loc.writeUInt32LE(1, 16)
    const crafted = Buffer.concat([body, innocentCd, rec, loc, bomb.subarray(-22)])
    const path = file('decoy64.docx', crafted)
    expect(() => readZipDirectory(path)).toThrow(/zip64 locator/)
    const r = (await run(['docs', 'read', path, '--json'])).json()
    expect(r, r.message).toMatchObject({ code: 'invalid_file' })
  })

  it('refuses a zip64 marker without its locator', () => {
    const plain = rawZip([{ name: 'a.xml' }])
    plain.writeUInt16LE(0xffff, plain.length - 22 + 10)
    expect(() => readZipDirectory(file('ffff.docx', plain))).toThrow(/zip64 locator/)
  })

  it('refuses oversized parts and totals', async () => {
    const part = file(
      'big.xlsx',
      rawZip([{ name: 'xl/worksheets/sheet1.xml', compressed: 100 * MB, uncompressed: 300 * MB }]),
    )
    expect((await run(['info', part, '--json'])).json()).toMatchObject({
      code: 'resource_limit',
      detail: { entry: 'xl/worksheets/sheet1.xml', limit: 256 * MB },
    })
    const total = file(
      'total.pptx',
      rawZip(
        Array.from({ length: 4 }, (_, i) => ({
          name: `ppt/media/${i}.bin`,
          compressed: 200 * MB,
          uncompressed: 200 * MB,
        })),
      ),
    )
    // each part under the 256 MiB part limit, together past the 512 MiB total
    const result = (await run(['slides', 'read', total, '--json'])).json()
    expect(result, result.message).toMatchObject({
      code: 'resource_limit',
      detail: { bytes: 800 * MB },
    })
  })

  it('refuses decompression bombs by declared ratio', async () => {
    const path = file(
      'bomb.docx',
      rawZip([{ name: 'word/document.xml', compressed: 100 * 1024, uncompressed: 100 * MB }]),
    )
    const r = (await run(['docs', 'read', path, '--json'])).json()
    expect(r, r.message).toMatchObject({
      code: 'resource_limit',
      detail: { limit: MAX_COMPRESSION_RATIO },
    })
    expect(r.suggestion).toContain('bomb')
  })

  it('applies the pptx family limits to a macro-enabled slideshow extension', () => {
    // .ppsm is the macro-enabled PowerPoint Slideshow format, the same container
    // as .ppsx. It was missing from FAMILY, so assertPackageWithinLimits took the
    // `if (!family) return` early-out and skipped every check for it.
    const bomb = rawZip([
      { name: 'ppt/slides/slide1.xml', compressed: 1024, uncompressed: 200 * MB },
    ])
    const path = file('bomb.ppsm', bomb)
    expect(() => assertPackageWithinLimits(path, 'ppsm')).toThrow(/beyond the \d+:1 limit/)
  })

  it('still lets a macro-enabled slideshow through when it is not a bomb', () => {
    const ok = rawZip([{ name: 'ppt/slides/slide1.xml', compressed: 64, uncompressed: 4096 }])
    expect(() => assertPackageWithinLimits(file('ok.ppsm', ok), 'ppsm')).not.toThrow()
  })

  it('refuses a part that inflates past the size it declares (a lying header)', async () => {
    // 64 MB of spaces in about 64 KB, declaring 1,000 bytes: every declared check passes
    const { deflateRawSync } = await import('node:zlib')
    const body = deflateRawSync(Buffer.alloc(64 * MB, 0x20), { level: 9 })
    const name = Buffer.from('word/document.xml')
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(8, 8)
    local.writeUInt32LE(body.length, 18)
    local.writeUInt32LE(1000, 22)
    local.writeUInt16LE(name.length, 26)
    const central = Buffer.alloc(46)
    central.writeUInt32LE(0x02014b50, 0)
    central.writeUInt16LE(8, 10)
    central.writeUInt32LE(body.length, 20)
    central.writeUInt32LE(1000, 24)
    central.writeUInt16LE(name.length, 28)
    const eocd = Buffer.alloc(22)
    eocd.writeUInt32LE(0x06054b50, 0)
    eocd.writeUInt16LE(1, 8)
    eocd.writeUInt16LE(1, 10)
    eocd.writeUInt32LE(46 + name.length, 12)
    eocd.writeUInt32LE(30 + name.length + body.length, 16)
    const path = file('liar.docx', Buffer.concat([local, name, body, central, name, eocd]))
    expect(() => assertPackageWithinLimits(path, 'docx')).toThrow(/inflates past the 1000 bytes/)
    const r = (await run(['docs', 'read', path, '--json'])).json()
    expect(r, r.message).toMatchObject({ code: 'resource_limit' })
  })

  it('lets a real document through untouched', async () => {
    const path = file('ok.docx', readFileSync(DOCX))
    const r = (await run(['info', path, '--json'])).json()
    expect(r.status).toBe('ok')
    const { entries } = readZipDirectory(path)!
    expect(entries.some((e) => e.name === 'word/document.xml')).toBe(true)
  })
})

// the entry chunk checks packages without loading an engine (docs/spec/agent-connector.md#startup)
describe('package limits', () => {
  it("the CLI's package limits are the engines' own", () => {
    expect(PACKAGE_LIMITS.docx).toEqual(DOCX_ZIP_LIMITS)
    expect(PACKAGE_LIMITS.pptx).toEqual(PPTX_ZIP_LIMITS)
    expect(PACKAGE_LIMITS.xlsx).toEqual({
      ...XLSX_ZIP_LIMITS,
      maxPartBytes: XLSX_ZIP_LIMITS.maxTotalBytes,
    })
  })
})

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof import('node:fs')>()
  return { ...fs, readSync: vi.fn(fs.readSync) }
})

it.each(['word/', 'word/document.xml'])('reads the payload of %s in bounded chunks', (name) => {
  const data = Buffer.alloc(80 * 1024, Buffer.from([0, 0, 0, 255, 255]))
  data[data.length - 5] = 1
  const bytes = writeZip([
    {
      data,
      meta: {
        name,
        nameBytes: Buffer.from(name),
        method: 8,
        flags: 0,
        crc: 0,
        csize: data.length,
        usize: 0,
        verMade: 20,
        verNeed: 20,
        time: 0,
        date: 0,
        intAttr: 0,
        extAttr: 0,
      },
    },
  ])
  const path = file('empty-folder.zip', bytes)
  vi.mocked(readSync).mockClear()
  assertPackageWithinLimits(path, 'docx')
  // Node also accepts an options object. The file reader uses the five-argument overload.
  const reads: readonly unknown[][] = vi.mocked(readSync).mock.calls
  const payload = reads.filter(
    ([, , , , offset]) =>
      Number(offset) >= 30 + name.length && Number(offset) < 30 + name.length + data.length,
  )
  // The tail starts inside this payload, but ends at EOF.
  const chunks = payload.filter(
    ([, , , length, offset]) => Number(offset) + Number(length) !== bytes.length,
  )
  expect(chunks.reduce((sum, [, , , length]) => sum + Number(length), 0)).toBe(data.length)
  expect(Math.max(...chunks.map(([, , , length]) => Number(length)))).toBeLessThanOrEqual(4096)
})

it('accepts a payload-free DEFLATE directory', () => {
  const path = file('empty-directory.docx', rawZip([{ name: 'word/', method: 8 }]))
  expect(() => assertPackageWithinLimits(path, 'docx')).not.toThrow()
})

it('preflights stored media without reading its payload', async () => {
  const { zipSync } = await import('fflate')
  const name = 'ppt/media/p.png'
  const data = Buffer.alloc(96 * 1024)
  const bytes = Buffer.from(zipSync({ [name]: data }, { level: 0 }))
  const path = file('stored.pptx', bytes)
  vi.mocked(readSync).mockClear()
  assertPackageWithinLimits(path, 'pptx')
  const reads: readonly unknown[][] = vi.mocked(readSync).mock.calls
  expect(
    reads.filter(
      ([, , , length, offset]) =>
        Number(offset) >= 30 + name.length &&
        Number(offset) + Number(length) <= 30 + name.length + data.length,
    ),
  ).toHaveLength(0)
})
