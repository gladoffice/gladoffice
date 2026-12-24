// SPDX-License-Identifier: Apache-2.0
// docs/spec/docs-encrypted-files.md. The fixtures come from
// tests/fixtures/encrypted/make-fixtures.py (msoffcrypto-tool and a standard writer).
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as CFB from 'cfb'
import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it, vi } from 'vitest'
import { decryptDocx, DocxCryptoError, isEncryptedPackage } from '../src/docx-crypto'

// the fixtures' password, set before the product became GladOffice
const PASSWORD = 'GladOffice pässwörd 1'
const here = dirname(fileURLToPath(import.meta.url))
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(here, 'fixtures', 'encrypted', name)))
const firstText = async (docx: Uint8Array) => {
  const xml = strFromU8(unzipSync(docx)['word/document.xml']!)
  return /<w:t[^>]*>([^<]*)<\/w:t>/.exec(xml)?.[1]
}
const stream = (bytes: Uint8Array, name: string) =>
  new Uint8Array(
    CFB.find(CFB.read(bytes, { type: 'array' }), `/${name}`)!.content as ArrayLike<number>,
  )
const failure = async (work: Promise<unknown>) => {
  const error = await work.then(
    () => null,
    (caught: unknown) => caught,
  )
  expect(error).toBeInstanceOf(DocxCryptoError)
  return (error as DocxCryptoError).reason
}
/** The fixture with its EncryptionInfo replaced. */
function withInfo(bytes: Uint8Array, info: Uint8Array) {
  const container = CFB.read(bytes, { type: 'array' })
  const entry = CFB.find(container, '/EncryptionInfo')!
  entry.content = info as unknown as CFB.CFB$Blob
  entry.size = info.length
  return new Uint8Array(CFB.write(container, { type: 'array' }) as ArrayLike<number>)
}

describe('encrypted Word files', () => {
  it('decrypts an agile-encrypted docx made by msoffcrypto-tool', async () => {
    const bytes = fixture('agile.docx')
    expect(isEncryptedPackage(bytes)).toBe(true)
    const opened = await decryptDocx(bytes, PASSWORD)
    expect(await firstText(opened.plain)).toBe('Agile secret text.')
  })

  it('hashes the password a step at a time: other tasks run meanwhile', async () => {
    let now = 0
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 1000))
    let tasks = 0
    let running = true
    const other = () => {
      tasks++
      if (running) setImmediate(other)
    }
    setImmediate(other)
    // a wrong password ends right after the hash, before the package's many WebCrypto calls
    expect(await failure(decryptDocx(fixture('agile.docx'), 'wrong'))).toBe('wrong-password')
    running = false
    clock.mockRestore()
    // 100,000 rounds, 100 a step
    expect(tasks).toBeGreaterThan(500)
  })

  it('decrypts a standard-encrypted docx', async () => {
    const opened = await decryptDocx(fixture('standard.docx'), PASSWORD)
    expect(await firstText(opened.plain)).toBe('Standard secret text.')
  })

  it('rejects a wrong password and accepts the right one afterwards', async () => {
    for (const name of ['agile.docx', 'standard.docx']) {
      const bytes = fixture(name)
      expect(await failure(decryptDocx(bytes, 'gladoffice pässwörd 1'))).toBe('wrong-password')
      expect((await decryptDocx(bytes, PASSWORD)).plain.length).toBeGreaterThan(0)
    }
  })

  it('refuses extensible encryption and CFB files without an encrypted package', async () => {
    const bytes = fixture('agile.docx')
    const info = stream(bytes, 'EncryptionInfo')
    info.set([3, 0, 3, 0])
    expect(await failure(decryptDocx(withInfo(bytes, info), PASSWORD))).toBe('unsupported')
    const container = CFB.utils.cfb_new()
    CFB.utils.cfb_add(container, '/WordDocument', new Uint8Array(600))
    const doc = new Uint8Array(CFB.write(container, { type: 'array' }) as ArrayLike<number>)
    expect(isEncryptedPackage(doc)).toBe(false)
    expect(await failure(decryptDocx(doc, PASSWORD))).toBe('unsupported')
  })

  it('re-encrypts with the source key encryptor and a fresh package salt', async () => {
    const bytes = fixture('agile.docx')
    const opened = await decryptDocx(bytes, PASSWORD)
    const saved = await opened.encrypt(opened.plain)
    const xml = (data: Uint8Array) =>
      new TextDecoder().decode(stream(data, 'EncryptionInfo').subarray(8))
    const encryptor = (text: string) => /<p:encryptedKey[^>]*>/.exec(text)![0]
    const attribute = (text: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(text)![1]
    for (const name of [
      'saltValue',
      'encryptedKeyValue',
      'encryptedVerifierHashInput',
      'spinCount',
    ])
      expect(attribute(encryptor(xml(saved)), name)).toBe(attribute(encryptor(xml(bytes)), name))
    const keyData = (text: string) => /<keyData[^>]*>/.exec(text)![0]
    expect(attribute(keyData(xml(saved)), 'saltValue')).not.toBe(
      attribute(keyData(xml(bytes)), 'saltValue'),
    )
    expect(Array.from(stream(saved, 'EncryptionInfo').subarray(0, 8))).toEqual([
      4, 0, 4, 0, 0x40, 0, 0, 0,
    ])
    const reopened = await decryptDocx(saved, PASSWORD)
    expect(reopened.plain).toEqual(opened.plain)
  })

  it('a standard-encrypted source re-encrypts as agile', async () => {
    const opened = await decryptDocx(fixture('standard.docx'), PASSWORD)
    const saved = await opened.encrypt(opened.plain)
    expect(Array.from(stream(saved, 'EncryptionInfo').subarray(0, 4))).toEqual([4, 0, 4, 0])
    expect(await failure(decryptDocx(saved, 'wrong'))).toBe('wrong-password')
    expect(await firstText((await decryptDocx(saved, PASSWORD)).plain)).toBe(
      'Standard secret text.',
    )
  })

  it('the HMAC of a re-encrypted package verifies', async () => {
    const opened = await decryptDocx(fixture('agile.docx'), PASSWORD)
    const saved = await opened.encrypt(opened.plain)
    // a flipped ciphertext byte fails the integrity check
    const container = CFB.read(saved, { type: 'array' })
    const entry = CFB.find(container, '/EncryptedPackage')!
    const pkg = new Uint8Array(entry.content as ArrayLike<number>)
    pkg[40] ^= 1
    entry.content = pkg as unknown as CFB.CFB$Blob
    const tampered = new Uint8Array(CFB.write(container, { type: 'array' }) as ArrayLike<number>)
    expect(await failure(decryptDocx(tampered, PASSWORD))).toBe('damaged')
    await expect(decryptDocx(saved, PASSWORD)).resolves.toBeDefined()
  })

  it('writes the compound file as cfb does, whatever the size and place of the package', async () => {
    const { plain } = await decryptDocx(fixture('agile.docx'), PASSWORD)
    // as Office writes it: a second large stream, before or after the package
    const withLarge = (name: string) => {
      const container = CFB.read(fixture('agile.docx'), { type: 'array' })
      CFB.utils.cfb_add(container, `/${name}`, new Uint8Array(5000).fill(9))
      return new Uint8Array(CFB.write(container, { type: 'array' }) as ArrayLike<number>)
    }
    const sources = [
      fixture('agile.docx'),
      fixture('standard.docx'),
      withLarge('A'),
      withLarge('Z'),
    ]
    for (const source of sources) {
      const opened = await decryptDocx(source, PASSWORD)
      for (const size of [900, 4080, 4096, 60_001, plain.length]) {
        const saved = await opened.encrypt(new Uint8Array(size).fill(5))
        expect(new Uint8Array((await decryptDocx(saved, PASSWORD)).plain)).toEqual(
          new Uint8Array(size).fill(5),
        )
        const again = CFB.read(saved, { type: 'array' })
        expect(new Uint8Array(CFB.write(again, { type: 'array' }) as Uint8Array)).toEqual(saved)
      }
    }
  }, 60_000)

  it('keeps the other compound-file streams when re-encrypting', async () => {
    const bytes = fixture('agile.docx')
    const opened = await decryptDocx(bytes, PASSWORD)
    const saved = await opened.encrypt(opened.plain)
    const names = (data: Uint8Array) =>
      CFB.read(data, { type: 'array' })
        // the cfb writer adds its own 4-byte marker stream
        .FullPaths.filter((path) => !path.endsWith('/') && !path.endsWith('\u0001Sh33tJ5'))
        .sort()
    expect(names(saved)).toEqual(names(bytes))
    const primary = names(bytes).find((path) => path.endsWith('Primary'))!
    const read = (data: Uint8Array) =>
      new Uint8Array(
        CFB.find(CFB.read(data, { type: 'array' }), primary)!.content as ArrayLike<number>,
      )
    expect(read(saved)).toEqual(read(bytes))
  })
})
