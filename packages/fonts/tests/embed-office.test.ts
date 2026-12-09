// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/font-embedding.md, section 4 (Faces Word and PowerPoint use), Acceptance: Core
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetDeviceFonts } from '../src/device'
import { setNativeFontReader } from '../src/device-faces'
import {
  embedFaces,
  type FaceStyle,
  type FontEmbedSetting,
  type FontUse,
  type StoredFace,
} from '../src/embed'
import { writeSfnt } from '../src/embed/merge'
import { officeFace } from '../src/embed/office-face'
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

  it('distinct family names outside ASCII get distinct PostScript names within 63 characters', () => {
    const carlito = repoFont('Carlito-Regular.ttf')
    const postscript = (family: string, style: FaceStyle = 'regular') =>
      nameString(officeFace(carlito, family, style), 6)
    const rule = /^[\x21-\x7e]{1,63}$/
    const names = [
      '宋体',
      '黑体',
      'Sans 宋体',
      'Sans 黑体',
      'x'.repeat(80) + '宋体',
      'x'.repeat(80) + '黑体',
    ]
    const written = names.map((family) => postscript(family))
    expect(new Set(written).size).toBe(names.length)
    for (const name of written) {
      expect(name).toMatch(rule)
      expect(name).not.toMatch(/[[\](){}<>/%]/)
      expect(name.endsWith('-Regular'), name).toBe(true)
    }
    expect(postscript('宋体')).toBe(written[0])
    expect(postscript('宋体', 'boldItalic')).toBe(written[0]!.replace('-Regular', '-BoldItalic'))
    // an ASCII family keeps its plain name
    expect(postscript('Glad Test')).toBe('GladTest-Regular')
    expect(postscript('y'.repeat(80), 'boldItalic')).toBe(`${'y'.repeat(52)}-BoldItalic`)
  })

  it('a single face keeps its vertical metrics', () => {
    const carlito = repoFont('Carlito-Regular.ttf')
    const parts = new Map<string, Uint8Array>()
    for (const [tag, t] of tables(carlito)) parts.set(tag, carlito.slice(t.at, t.at + t.length))
    const vhea = new Uint8Array(36)
    new DataView(vhea.buffer).setUint32(0, 0x00011000)
    parts.set('vhea', vhea)
    parts.set('vmtx', new Uint8Array(4))
    parts.set('VORG', new Uint8Array(8))
    const out = officeFace(writeSfnt(view(carlito).getUint32(0), parts), 'Carlito', 'regular')
    for (const tag of ['vhea', 'vmtx', 'VORG']) expect(tables(out).has(tag), tag).toBe(true)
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

  it('a stored regular face is cut again for characters only a bold run uses', async () => {
    const cut = (await embedFaces([use('Lora', { regular: 'abc' })], [], ON)).faces[0]!.bytes
    const stored: StoredFace[] = [{ family: 'Lora', style: 'regular', bytes: cut }]
    const { faces } = await embedFaces([use('Lora', { bold: 'xyz' })], stored, ON)
    const regular = faces.find((f) => f.style === 'regular')!
    expect(regular.stored).toBe(false)
    expect(codes(regular.bytes)).toEqual(codesOf('xyz '))
  })

  it("a regular face that cannot be cut leaves the family's other faces written", async () => {
    const bold = (await embedFaces([use('Lora', { bold: 'xyz' })], [], ON)).faces.find(
      (f) => f.style === 'bold',
    )!.bytes
    const served = globalThis.fetch
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input).endsWith('.woff2') ? { ok: false } : served(input),
    )
    const stored: StoredFace[] = [{ family: 'Lora', style: 'bold', bytes: bold }]
    const { faces, kept } = await embedFaces([use('Lora', { bold: 'xyz' })], stored, ON)
    expect(kept).toEqual([])
    expect(faces).toEqual([{ family: 'Lora', style: 'bold', bytes: bold, stored: true }])
  })

  it('the cmap keeps the Unicode variation sequences record', async () => {
    const face = (await embedFaces([use('Lora', { regular: 'Hi' })], [], ON)).faces[0]!.bytes
    const source = tables(face)
    // records (0,3) and (3,1) share subtable A (Lora's own format 4); (0,5) is an empty format 14
    const own = face.slice(at(face, 'cmap'), at(face, 'cmap') + source.get('cmap')!.length)
    const ov = view(own)
    const sub = ov.getUint32(8)
    const formatA = own.slice(sub, sub + ov.getUint16(sub + 2))
    const format14 = new Uint8Array(10)
    new DataView(format14.buffer).setUint16(0, 14)
    new DataView(format14.buffer).setUint32(2, 10)
    const header = 4 + 3 * 8
    const cmap = new Uint8Array(header + formatA.length + format14.length)
    const cv = new DataView(cmap.buffer)
    cv.setUint16(2, 3)
    const records: [number, number, number][] = [
      [0, 3, header],
      [0, 5, header + formatA.length],
      [3, 1, header],
    ]
    records.forEach(([platform, encoding, offset], i) => {
      cv.setUint16(4 + i * 8, platform)
      cv.setUint16(6 + i * 8, encoding)
      cv.setUint32(8 + i * 8, offset)
    })
    cmap.set(formatA, header)
    cmap.set(format14, header + formatA.length)
    const parts = new Map<string, Uint8Array>()
    for (const [tag, t] of source) parts.set(tag, face.slice(t.at, t.at + t.length))
    parts.set('cmap', cmap)
    const out = officeFace(writeSfnt(view(face).getUint32(0), parts), 'Lora', 'regular')
    expect(cmapRecords(out)).toEqual([
      [0, 5],
      [3, 1],
    ])
    expect(codes(out)).toEqual(codes(face))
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
