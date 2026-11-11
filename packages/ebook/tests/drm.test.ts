// SPDX-License-Identifier: Apache-2.0
import { strToU8, zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { refusal } from '../src/drm'
import { writeEpub } from '../src/epub-write'
import { writeKf8 } from '../src/kf8-write'
import { sampleBook } from './fixtures'

const encryption = (algorithms: string[]) =>
  strToU8(
    `<?xml version="1.0"?><encryption xmlns="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:enc="http://www.w3.org/2001/04/xmlenc#">` +
      algorithms
        .map(
          (a, i) =>
            `<enc:EncryptedData><enc:EncryptionMethod Algorithm="${a}"/><enc:CipherData><enc:CipherReference URI="OEBPS/f${i}"/></enc:CipherData></enc:EncryptedData>`,
        )
        .join('') +
      `</encryption>`,
  )

const epubWith = (algorithms: string[]) =>
  zipSync({
    mimetype: [strToU8('application/epub+zip'), { level: 0 }],
    'META-INF/container.xml': strToU8('<container/>'),
    'META-INF/encryption.xml': encryption(algorithms),
  })

describe('drm', () => {
  it('a protected EPUB is refused', () => {
    expect(refusal(epubWith(['http://www.w3.org/2001/04/xmlenc#aes128-cbc']))).toBe('drm')
    // obfuscated fonts and one encrypted chapter is still protected
    expect(
      refusal(
        epubWith([
          'http://www.idpf.org/2008/embedding',
          'http://www.w3.org/2001/04/xmlenc#aes256-cbc',
        ]),
      ),
    ).toBe('drm')
  })

  it('an EPUB with only obfuscated fonts opens', () => {
    expect(
      refusal(epubWith(['http://www.idpf.org/2008/embedding', 'http://ns.adobe.com/pdf/enc#RC'])),
    ).toBeNull()
    expect(refusal(writeEpub(sampleBook()))).toBeNull()
  })

  it('a protected MOBI is refused', () => {
    const bytes = writeKf8(sampleBook())
    expect(refusal(bytes)).toBeNull()
    // the PalmDOC header's encryption type: 2 is Mobipocket DRM
    const record0 = new DataView(bytes.buffer).getUint32(78)
    bytes[record0 + 13] = 2
    expect(refusal(bytes)).toBe('drm')
  })

  it('a KFX container is not opened', () => {
    expect(refusal(Uint8Array.from([...strToU8('CONT'), 2, 0, 0, 0]))).toBe('kfx')
  })
})
