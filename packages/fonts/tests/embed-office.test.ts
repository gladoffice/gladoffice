// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/font-embedding.md, section 4 (Faces Word and PowerPoint use), Acceptance: Core
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDeviceFonts } from '../src/device'
import { setNativeFontReader } from '../src/device-faces'
import { embedFaces, type FaceStyle, type FontEmbedSetting, type FontUse } from '../src/embed'
import { characterMap, nameString } from '../src/sfnt'
import { fontData, localFontAccess, repoFont, serveOwnOrigin, tables } from './helpers'

const ON: FontEmbedSetting = { embed: true, scope: 'characters', families: null }
const use = (family: string, text: FontUse['text']): FontUse => ({ family, text })
const codes = (bytes: Uint8Array) => [...characterMap(bytes).keys()].sort((a, b) => a - b)
const codesOf = (text: string) =>
  [...new Set(text)].map((c) => c.codePointAt(0)!).sort((a, b) => a - b)
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
const at = (bytes: Uint8Array, tag: string) => tables(bytes).get(tag)!.at

/** The name IDs a face's `name` table holds. */
function nameIds(bytes: Uint8Array): number[] {
  const v = view(bytes)
  const name = at(bytes, 'name')
  const ids = new Set<number>()
  for (let i = 0; i < v.getUint16(name + 2); i++) ids.add(v.getUint16(name + 6 + i * 12 + 6))
  return [...ids].sort((a, b) => a - b)
}

/** The (platform, encoding) records of a face's `cmap`. */
function cmapRecords(bytes: Uint8Array): [number, number][] {
  const v = view(bytes)
  const cmap = at(bytes, 'cmap')
  return Array.from({ length: v.getUint16(cmap + 2) }, (_, i) => [
    v.getUint16(cmap + 4 + i * 8),
    v.getUint16(cmap + 6 + i * 8),
  ])
}

const STYLE_NAME: Record<FaceStyle, string> = {
  regular: 'Regular',
  bold: 'Bold',
  italic: 'Italic',
  boldItalic: 'Bold Italic',
}
/** fsSelection Italic, Bold and Regular bits; head.macStyle Bold and Italic bits */
const SELECTION: Record<FaceStyle, number> = {
  regular: 0x40,
  bold: 0x20,
  italic: 0x01,
  boldItalic: 0x21,
}
const MAC_STYLE: Record<FaceStyle, number> = { regular: 0, bold: 1, italic: 2, boldItalic: 3 }

beforeEach(() => void serveOwnOrigin())
afterEach(() => {
  vi.unstubAllGlobals()
  setNativeFontReader(null)
  resetDeviceFonts()
  Reflect.deleteProperty(window, 'queryLocalFonts')
})

describe('faces Word and PowerPoint use', () => {
  it('every face of a family holds the same characters, and the regular face is always written', async () => {
    const { faces } = await embedFaces([use('Lora', { bold: 'Bold', italic: 'xyz' })], [], ON)
    expect(faces.map((f) => f.style)).toEqual(['regular', 'bold', 'italic'])
    for (const face of faces) expect(codes(face.bytes), face.style).toEqual(codesOf('Boldxyz '))
    // Used slices: the same slices in every face
    const slices = await embedFaces([use('Lora', { regular: 'a', bold: 'Łódź' })], [], {
      ...ON,
      scope: 'slices',
    })
    const [regular, bold] = slices.faces.map((f) => codes(f.bytes))
    expect(regular).toEqual(bold)
  })

  it('each face is named and flagged as its style', async () => {
    const text = { regular: 'Hi', bold: 'Hi', italic: 'Hi', boldItalic: 'Hi' }
    const { faces } = await embedFaces([use('Lora', text)], [], ON)
    expect(faces.map((f) => f.style)).toEqual(['regular', 'bold', 'italic', 'boldItalic'])
    const ids = new Set<string>()
    for (const { style, bytes } of faces) {
      const name = STYLE_NAME[style]
      expect(nameString(bytes, 1), style).toBe('Lora')
      expect(nameString(bytes, 2), style).toBe(name)
      expect(nameString(bytes, 4), style).toBe(`Lora ${name}`)
      expect(nameString(bytes, 6), style).toBe(`Lora-${name.replace(' ', '')}`)
      ids.add(nameString(bytes, 3))
      expect(
        nameIds(bytes).filter((id) => id === 16 || id === 17 || id >= 256),
        style,
      ).toEqual([])
      const v = view(bytes)
      expect(v.getUint16(at(bytes, 'OS/2') + 62) & 0x61, style).toBe(SELECTION[style])
      expect(v.getUint16(at(bytes, 'head') + 44) & 3, style).toBe(MAC_STYLE[style])
    }
    expect(ids.size).toBe(4)
    // a variable CJK family pinned to 700: its names are not the default instance's ("Thin")
    const cjk = await embedFaces([use('Noto Sans SC', { regular: '中文', bold: '中文' })], [], ON)
    for (const { style, bytes } of cjk.faces) {
      expect(nameString(bytes, 1), style).toBe('Noto Sans SC')
      expect(nameString(bytes, 4), style).toBe(`Noto Sans SC ${STYLE_NAME[style]}`)
    }
  })

  it('a written face has no STAT or variation tables, only Windows cmap records and nothing after its last table', async () => {
    const lora = await embedFaces([use('Lora', { regular: 'Hello', bold: 'Hello' })], [], ON)
    const bytes = repoFont('Caladea-Regular.ttf')
    localFontAccess([fontData('Device Serif', 'Regular', 'Caladea-Regular', bytes)])
    const device = await embedFaces([use('Device Serif', { regular: 'Hi' })], [], {
      ...ON,
      families: ['Device Serif'],
    })
    for (const { family, style, bytes } of [...lora.faces, ...device.faces]) {
      const label = `${family} ${style}`
      const list = tables(bytes)
      for (const tag of ['STAT', 'fvar', 'gvar', 'HVAR', 'MVAR', 'avar'])
        expect(list.has(tag), `${label} ${tag}`).toBe(false)
      expect(
        cmapRecords(bytes).every(([platform]) => platform === 3),
        label,
      ).toBe(true)
      let end = 0
      for (const t of list.values()) end = Math.max(end, (t.at + t.length + 3) & ~3)
      expect(bytes.length, label).toBe(end)
    }
  })

  it("a merged face's Unicode and code page ranges cover its slices", async () => {
    const { faces } = await embedFaces([use('Noto Sans SC', { regular: 'Hi 中文' })], [], ON)
    const bytes = faces[0]!.bytes
    const v = view(bytes)
    const os2 = at(bytes, 'OS/2')
    // ulUnicodeRange bit 0 Basic Latin (range 1), bit 59 CJK Unified Ideographs (range 2, bit 27)
    expect(v.getUint32(os2 + 42) & 1).toBe(1)
    expect((v.getUint32(os2 + 46) >>> 27) & 1).toBe(1)
    // ulCodePageRange1 bit 18: Chinese Simplified (936)
    expect((v.getUint32(os2 + 78) >>> 18) & 1).toBe(1)
  })
})
