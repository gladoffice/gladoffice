// SPDX-License-Identifier: Apache-2.0
// Which old Office files need a password (docs/spec/docs-encrypted-files.md, Old formats).
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { isProtectedPackage, needsPassword } from '../src/compound-file'

const root = join(import.meta.dirname, '../../..')
const read = (file: string) => new Uint8Array(readFileSync(join(root, file)))
const CFB = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]
/** a compound file with a stream that starts at a 64-byte sector */
const compound = (stream: number[]) => {
  const bytes = new Uint8Array(2048)
  bytes.set(CFB)
  bytes.set(stream, 512 + 192)
  return bytes
}
const BOF = [0x09, 0x08, 0x10, 0, 0, 0x06, 0x05, 0, ...new Array(12).fill(1)]
const FILEPASS = [0x2f, 0, 0x36, 0, 1, 0]
const fib = (flags: number) => [0xec, 0xa5, 0xc1, 0, 0, 0, 0, 0, 0, 0, 0xf0, flags, 0xbf, 0]
const user = (token: number[]) => [0, 0, 0xf6, 0x0f, 0x24, 0, 0, 0, 0x14, 0, 0, 0, ...token]

describe('needsPassword', () => {
  it('a FilePass record after the BOF of an xls needs a password', () => {
    expect(needsPassword(compound([...BOF, ...FILEPASS]))).toBe(true)
    expect(needsPassword(compound([...BOF, 0x86, 0, 0, 0, ...FILEPASS]))).toBe(true)
    // Excel 95: a shorter BOF
    expect(needsPassword(compound([9, 8, 8, 0, 0, 5, 5, 0, 1, 1, 1, 1, ...FILEPASS]))).toBe(true)
  })

  it('an encrypted doc and an encrypted ppt need a password', () => {
    expect(needsPassword(compound(fib(0x13)))).toBe(true)
    expect(needsPassword(compound(user([0xdf, 0xc4, 0xd1, 0xf3])))).toBe(true)
  })

  it('a password-encrypted package needs one, whatever its name', () => {
    expect(needsPassword(read('packages/docs-core/tests/fixtures/encrypted/agile.docx'))).toBe(true)
  })

  it('only a file named as an Office package is a protected one', () => {
    // a message or an old workbook that holds a protected file names the same stream
    const bytes = read('packages/docs-core/tests/fixtures/encrypted/agile.docx')
    for (const name of [
      'a.docx',
      'a.DOTM',
      'a.xlsx',
      'a.xlsb',
      'a.xltx',
      'a.pptx',
      'a.ppsm',
      'a.potx',
    ])
      expect(isProtectedPackage({ name, bytes }), name).toBe(true)
    for (const name of ['Payroll.msg', 'Old.xls', 'Old.ppt', 'docx'])
      expect(isProtectedPackage({ name, bytes }), name).toBe(false)
    expect(isProtectedPackage({ name: 'a.xlsx', bytes: new Uint8Array(9) })).toBe(false)
  })

  it('never calls an ordinary file protected', () => {
    for (const file of [
      'packages/file-parse/tests/fixtures/legacy-sample.doc',
      'packages/file-parse/tests/fixtures/legacy-sample.ppt',
      'apps/sheets/tests/fixtures/legacy-array-formula.xls',
      'e2e/fixtures/conversion-matrix/matrix.xls',
    ])
      expect(needsPassword(read(file)), file).toBe(false)
    expect(needsPassword(compound(fib(0x12)))).toBe(false)
    expect(needsPassword(compound(user([0x5f, 0xc0, 0x91, 0xe3])))).toBe(false)
    // the record's bytes later in the stream, not after the BOF
    expect(needsPassword(compound([...BOF, 0xe1, 0, 2, 0, 0xb0, 4, ...FILEPASS]))).toBe(false)
    expect(needsPassword(new Uint8Array([0x50, 0x4b, 3, 4]))).toBe(false)
    expect(needsPassword(new Uint8Array())).toBe(false)
  })
})
