// SPDX-License-Identifier: Apache-2.0
/**
 * Books the viewer refuses (docs/spec/viewers.md, E-book): an EPUB whose
 * `META-INF/encryption.xml` names anything but font obfuscation, a MOBI or AZW3 whose
 * PalmDOC header has an encryption type other than 0, and KFX. DOM-free.
 */
import { strFromU8, unzipSync } from 'fflate'

export type Refusal = 'drm' | 'kfx'

/** the font obfuscation algorithms of IDPF and Adobe: the font stays readable to us */
const OBFUSCATION = new Set([
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
])

const ascii = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(at, at + length))

/** why the book cannot be opened, or null when it can */
export function refusal(bytes: Uint8Array): Refusal | null {
  if (ascii(bytes, 0, 4) === 'CONT') return 'kfx'
  if (bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    let files: Record<string, Uint8Array>
    try {
      files = unzipSync(bytes, { filter: (file) => file.name === 'META-INF/encryption.xml' })
    } catch {
      return null
    }
    const xml = files['META-INF/encryption.xml']
    if (!xml) return null
    const algorithms = [...strFromU8(xml).matchAll(/Algorithm\s*=\s*["']([^"']*)["']/g)].map(
      (m) => m[1]!,
    )
    return algorithms.some((a) => !OBFUSCATION.has(a)) ? 'drm' : null
  }
  const type = ascii(bytes, 60, 8)
  if ((type === 'BOOKMOBI' || type === 'TEXtREAd') && bytes.length >= 86) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    const record0 = view.getUint32(78)
    if (record0 + 14 <= bytes.length && view.getUint16(record0 + 12) !== 0) return 'drm'
  }
  return null
}
