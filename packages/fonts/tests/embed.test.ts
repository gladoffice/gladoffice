// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/font-embedding.md, Acceptance: Core
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadFontkit } from '@gladoffice/pdf-text'
import { resetDeviceFonts } from '../src/device'
import {
  DEFAULT_FONT_EMBED_SETTING,
  chosenFamilies,
  embedFaces,
  familyStatus,
  fontEmbedRows,
  unavailableFonts,
  type FontEmbedSetting,
  type FontUse,
  type StoredFace,
} from '../src/embed'
import { replacedFonts } from '../src/substitution'
import { facesForWeight, familyFaces, inRange } from '../src/loader'
import type { HostedFace, HostedFaces } from '../src/hosted'
import { characterMap, faceStyle } from '../src/sfnt'
import { hostedFile, sliceText } from '../src/sfnt-bytes'
import { fontData, localFontAccess, repoFont, serveOwnOrigin, tables, withFsType } from './helpers'

const ON: FontEmbedSetting = { embed: true, scope: 'characters', families: null }
const only = (...families: string[]): FontEmbedSetting => ({ ...ON, families })
const use = (family: string, text: FontUse['text']): FontUse => ({ family, text })
const codes = (bytes: Uint8Array) => [...characterMap(bytes).keys()].sort((a, b) => a - b)
const inRangeOf = (list: HostedFaces, face: HostedFace, char: string) =>
  face.r === undefined || inRange(list.ranges[face.r]!)(char.codePointAt(0)!)
const codesOf = (text: string) =>
  [...new Set(text)].map((c) => c.codePointAt(0)!).sort((a, b) => a - b)

/** `local()` names the probe finds installed. */
function installed(...names: string[]) {
  vi.stubGlobal(
    'FontFace',
    class {
      constructor(
        _family: string,
        private source: string,
      ) {}
      load() {
        return names.some((n) => this.source === `local(${JSON.stringify(n)})`)
          ? Promise.resolve(this)
          : Promise.reject(new Error('not installed'))
      }
    },
  )
}

beforeEach(() => void serveOwnOrigin())
afterEach(() => {
  vi.unstubAllGlobals()
  resetDeviceFonts()
  Reflect.deleteProperty(window, 'queryLocalFonts')
})

describe('the list', () => {
  it('a GladOffice font is listed embeddable and checked by default', async () => {
    const [row] = await fontEmbedRows([use('Lora', { regular: 'Hi', bold: 'Yo' })])
    expect(row).toEqual({
      family: 'Lora',
      status: 'hosted',
      selectable: true,
      checked: true,
      star: false,
      styles: ['regular', 'bold'],
    })
  })

  it('a device font is selectable, unchecked and starred, whatever its fsType', async () => {
    // Restricted License embedding: the bits do not block a device font
    const restricted = withFsType(repoFont('Caladea-Regular.ttf'), 0x0002)
    localFontAccess([fontData('Device Serif', 'Regular', 'Caladea-Regular', restricted)])
    const [row] = await fontEmbedRows([use('Device Serif', { regular: 'Hi' })])
    expect(row).toMatchObject({ status: 'device', selectable: true, checked: false, star: true })
    const { faces, kept } = await embedFaces(
      [use('Device Serif', { regular: 'Hi' })],
      [],
      only('Device Serif'),
    )
    expect(kept).toEqual([])
    expect(faces.map((f) => [f.family, f.style, f.stored])).toEqual([
      ['Device Serif', 'regular', false],
    ])
    expect(codes(faces[0]!.bytes)).toEqual(codesOf('Hi '))
    // fsType bit 8 (no subsetting): the whole face, even with subsetting on
    const whole = withFsType(repoFont('Caladea-Regular.ttf'), 0x0100)
    resetDeviceFonts()
    localFontAccess([fontData('Whole Serif', 'Regular', 'Caladea-Regular', whole)])
    const all = await embedFaces([use('Whole Serif', { regular: 'Hi' })], [], only('Whole Serif'))
    expect(codes(all.faces[0]!.bytes)).toEqual(codes(whole))
  })

  it('an Office family drawn by a metric-compatible face is listed but not embeddable', async () => {
    const families = [
      'Calibri',
      'Cambria',
      'Arial',
      'Times New Roman',
      'Courier New',
      'Helvetica',
      'Aptos',
    ]
    const rows = await fontEmbedRows(families.map((f) => use(f, { regular: 'Hi' })))
    for (const row of rows)
      expect(row, row.family).toMatchObject({
        status: 'metric-only',
        selectable: false,
        checked: false,
        star: false,
      })
    const { faces, kept } = await embedFaces(
      [use('Calibri', { regular: 'Hi' })],
      [],
      only('Calibri'),
    )
    expect(faces).toEqual([])
    expect(kept).toEqual([{ family: 'Calibri', reason: 'metric-only' }])
    // an Office family installed on the device is a device row
    localFontAccess([fontData('Calibri', 'Regular', 'Calibri', repoFont('Carlito-Regular.ttf'))])
    resetDeviceFonts()
    expect(await familyStatus('Calibri')).toBe('device')
  })

  it('a device font without access is greyed, with a grant action only where access can be asked', async () => {
    installed('Segoe Print')
    // Chromium before the grant: the user can allow access, so the row offers it
    localFontAccess([], 'prompt')
    const [row] = await fontEmbedRows([use('Segoe Print', { regular: 'Hi' })])
    expect(row).toMatchObject({ status: 'no-access', selectable: false, checked: false })
    // without Local Font Access there is nothing to ask
    Reflect.deleteProperty(window, 'queryLocalFonts')
    expect(await familyStatus('Segoe Print')).toBe('no-browser-access')
    // a family the device lacks is missing
    expect(await familyStatus('Nowhere Sans')).toBe('missing')
  })

  it('Firefox and Safari list device fonts as unreadable', async () => {
    installed('Device Serif')
    const [row] = await fontEmbedRows([use('Device Serif', { regular: 'Hi' })])
    expect(row).toMatchObject({
      status: 'no-browser-access',
      selectable: false,
      checked: false,
      star: false,
    })
    const { faces, kept } = await embedFaces(
      [use('Device Serif', { regular: 'Hi' })],
      [],
      only('Device Serif'),
    )
    expect(faces).toEqual([])
    expect(kept).toEqual([{ family: 'Device Serif', reason: 'no-browser-access' }])
  })

  it('generic families and the math font are not listed', async () => {
    const families = [
      'serif',
      'sans-serif',
      'monospace',
      'system-ui',
      'STIX Two Math',
      'Cambria Math',
      'Apple Color Emoji',
      'Noto Color Emoji',
      'Lora',
    ]
    const rows = await fontEmbedRows(families.map((f) => use(f, { regular: 'x' })))
    expect(rows.map((r) => r.family)).toEqual(['Lora'])
  })

  it('the default choice is the hosted and stored families', async () => {
    localFontAccess([
      fontData('Device Serif', 'Regular', 'Caladea-Regular', repoFont('Caladea-Regular.ttf')),
    ])
    const stored: StoredFace[] = [
      { family: 'Stored Sans', style: 'regular', bytes: repoFont('Carlito-Regular.ttf') },
    ]
    const uses = ['Calibri', 'Device Serif', 'Stored Sans', 'Lora', 'Nowhere Sans'].map((f) =>
      use(f, { regular: 'Hi' }),
    )
    const rows = await fontEmbedRows(uses, stored)
    expect(rows.map((r) => [r.family, r.status])).toEqual([
      ['Lora', 'hosted'],
      ['Stored Sans', 'stored'],
      ['Device Serif', 'device'],
      ['Calibri', 'metric-only'],
      ['Nowhere Sans', 'missing'],
    ])
    expect(chosenFamilies(rows, DEFAULT_FONT_EMBED_SETTING)).toEqual(['Lora', 'Stored Sans'])
    expect(chosenFamilies(rows, only('device serif', 'Gone Font'))).toEqual(['Device Serif'])
    // embedding off writes nothing
    expect(await embedFaces(uses, stored, DEFAULT_FONT_EMBED_SETTING)).toEqual({
      faces: [],
      kept: [],
    })
  })
})

describe('fonts that will be replaced (section 10)', () => {
  it('a missing family and a look-alike Office stand-in are replaced; metric-compatible and installed ones are not', async () => {
    installed('Device Serif')
    const stored: StoredFace[] = [
      { family: 'Stored Sans', style: 'regular', bytes: repoFont('Carlito-Regular.ttf') },
    ]
    const families = ['Lora', 'Stored Sans', 'Device Serif', 'Calibri', 'Aptos', 'Nowhere Sans']
    const rows = await fontEmbedRows(
      families.map((f) => use(f, { regular: 'Hi' })),
      stored,
    )
    expect(replacedFonts(rows)).toEqual([
      { family: 'Aptos', face: null },
      { family: 'Nowhere Sans', face: null },
    ])
  })

  it('unavailableFonts names the stand-in the editor gives, else none', async () => {
    const uses = ['Nowhere Sans', 'Gone Serif', 'Lora'].map((f) => use(f, { regular: 'Hi' }))
    expect(
      await unavailableFonts(uses, [], (f) => (f === 'Gone Serif' ? 'Noto Serif' : null)),
    ).toEqual([
      { family: 'Nowhere Sans', face: null },
      { family: 'Gone Serif', face: 'Noto Serif' },
    ])
    const [row] = await fontEmbedRows([use('Nowhere Sans', { regular: 'Hi' })])
    expect(replacedFonts([{ ...row!, standIn: 'Noto Sans' }])).toEqual([
      { family: 'Nowhere Sans', face: 'Noto Sans' },
    ])
  })
})

describe('the faces', () => {
  it('faces are static instances at 400 and 700, upright and italic', async () => {
    const fontkit = await loadFontkit()
    const text = { regular: 'Hi', bold: 'Hi', italic: 'Hi', boldItalic: 'Hi' }
    const { faces } = await embedFaces([use('Lora', text)], [], ON)
    expect(faces.map((f) => f.style)).toEqual(['regular', 'bold', 'italic', 'boldItalic'])
    for (const face of faces) {
      expect(tables(face.bytes).has('fvar')).toBe(false)
      expect(tables(face.bytes).has('gvar')).toBe(false)
    }
    const styles = faces.map((f) => faceStyle(f.bytes))
    expect(styles.map((s) => s.italic)).toEqual([false, false, true, true])
    const widths = faces.map((f) => fontkit.create(f.bytes).glyphForCodePoint(72).advanceWidth)
    expect(widths[1]).toBeGreaterThan(widths[0]!)
    expect(widths[3]).toBeGreaterThan(widths[2]!)
    // a single-weight family without italics: no synthesized style, its text joins the upright face
    const abril = await embedFaces(
      [use('Abril Fatface', { regular: 'a', bold: 'b', italic: 'c' })],
      [],
      ON,
    )
    expect(abril.faces.map((f) => f.style)).toEqual(['regular'])
    expect(codes(abril.faces[0]!.bytes)).toEqual(codesOf('abc '))
  })

  it("a subset face holds the document's characters and the space", async () => {
    const { faces } = await embedFaces([use('Lora', { regular: 'Hello' })], [], ON)
    expect(faces).toHaveLength(1)
    expect(codes(faces[0]!.bytes)).toEqual(codesOf('Helo '))
  })

  it('characters across several slices are merged into one face', async () => {
    const fontkit = await loadFontkit()
    const latin = 'Hello é'
    const ext = 'Łódź ŵ'
    const { faces } = await embedFaces([use('Lora', { regular: latin + ext })], [], ON)
    expect(faces).toHaveLength(1)
    const bytes = faces[0]!.bytes
    expect(codes(bytes)).toEqual(codesOf(latin + ext + ' '))
    // a valid sfnt: the whole file sums to the magic number
    const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
    let sum = 0
    for (let i = 0; i + 4 <= bytes.length; i += 4) sum = (sum + v.getUint32(i)) >>> 0
    expect(sum).toBe(0xb1b0afba)
    // every character keeps its outline (composites renumbered) and its advance
    const merged = fontkit.create(bytes)
    const list = (await familyFaces('Lora'))!
    const upright = list.faces.filter((f) => !f.italic)
    const sliceFonts = await Promise.all(
      upright.map(async (f) => fontkit.create((await hostedFile('Lora', f))!)),
    )
    for (const char of [...new Set(latin + ext)].filter((c) => c !== ' ')) {
      const glyph = merged.glyphForCodePoint(char.codePointAt(0)!)
      expect(glyph.id, char).toBeGreaterThan(0)
      expect(glyph.path.toSVG().length, char).toBeGreaterThan(0)
      const source = sliceFonts.find((f) => f.hasGlyphForCodePoint(char.codePointAt(0)!))!
      expect(glyph.advanceWidth, char).toBe(
        source.glyphForCodePoint(char.codePointAt(0)!).advanceWidth,
      )
      expect(glyph.bbox.width, char).toBeCloseTo(
        source.glyphForCodePoint(char.codePointAt(0)!).bbox.width,
        0,
      )
    }
    // Chinese text spans many slices of a CJK family
    const chinese = '你好，世界。文档字体嵌入'
    const cjk = await embedFaces([use('Noto Sans SC', { regular: chinese })], [], ON)
    expect(cjk.faces).toHaveLength(1)
    const font = fontkit.create(cjk.faces[0]!.bytes)
    for (const char of chinese)
      expect(
        font.glyphForCodePoint(char.codePointAt(0)!).path.toSVG().length,
        char,
      ).toBeGreaterThan(0)
  })

  it('a face without subsetting keeps every character of its slices', async () => {
    const { faces } = await embedFaces([use('Lora', { regular: 'Hi' })], [], {
      ...ON,
      scope: 'font',
    })
    expect(faces).toHaveLength(1)
    const list = (await familyFaces('Lora'))!
    const all = new Set<number>()
    for (const face of list.faces.filter((f) => !f.italic))
      for (const code of characterMap((await hostedFile('Lora', face))!).keys()) all.add(code)
    const merged = new Set(codes(faces[0]!.bytes))
    // every character a slice draws (the ranges decide which slice draws a shared one)
    const lost = [...all].filter((c) => !merged.has(c))
    expect(lost).toEqual([])
  })

  it('each scope embeds the expected characters of a Latin and Chinese sample', async () => {
    const latin = 'GladOffice'
    const chinese = '你好，世界。文档字体嵌入'
    const sample = [use('Outfit', { regular: latin }), use('Noto Sans SC', { regular: chinese })]
    const embedded = async (scope: FontEmbedSetting['scope']) =>
      (await embedFaces(sample, [], { ...ON, scope })).faces
    const [font, slices, glyphs] = await Promise.all([
      embedded('font'),
      embedded('slices'),
      embedded('characters'),
    ])
    for (const faces of [font, slices, glyphs])
      expect(faces.map((f) => [f.family, f.style])).toEqual([
        ['Outfit', 'regular'],
        ['Noto Sans SC', 'regular'],
      ])
    // Used characters: the text and the space
    expect(codes(glyphs[0]!.bytes)).toEqual(codesOf(`${latin} `))
    expect(codes(glyphs[1]!.bytes)).toEqual(codesOf(`${chinese} `))
    // Used slices: every character of each slice the text touches, and no other slice
    const sliceCodes = async (family: string, text: string) => {
      const list = (await familyFaces(family))!
      const upright = facesForWeight(list.faces, 400, false)
      const touched = [...sliceText(list, upright, `${text} `).keys()]
      const all = new Set<number>()
      for (const f of touched)
        for (const code of characterMap((await hostedFile(family, f))!).keys())
          if (inRangeOf(list, f, String.fromCodePoint(code))) all.add(code)
      return { all, touched: touched.length, slices: upright.length }
    }
    for (const [i, [family, text]] of (
      [
        ['Outfit', latin],
        ['Noto Sans SC', chinese],
      ] as const
    ).entries()) {
      const want = await sliceCodes(family, text)
      expect(want.touched).toBeLessThan(want.slices)
      const got = new Set(codes(slices[i]!.bytes))
      expect(
        [...want.all].filter((c) => !got.has(c)),
        family,
      ).toEqual([])
      // Whole font: at least every character of the slices, more than Used slices
      expect(codes(font[i]!.bytes).length, family).toBeGreaterThan(got.size)
      expect(got.size, family).toBeGreaterThan(codes(glyphs[i]!.bytes).length)
    }
  }, 120_000)

  it('a device face is whole under Whole font and Used slices', async () => {
    const bytes = repoFont('Caladea-Regular.ttf')
    localFontAccess([fontData('Device Serif', 'Regular', 'Caladea-Regular', bytes)])
    const whole = codes(bytes)
    for (const scope of ['font', 'slices'] as const) {
      const { faces } = await embedFaces([use('Device Serif', { regular: 'Hi' })], [], {
        ...only('Device Serif'),
        scope,
      })
      expect(codes(faces[0]!.bytes), scope).toEqual(whole)
    }
    const { faces } = await embedFaces(
      [use('Device Serif', { regular: 'Hi' })],
      [],
      only('Device Serif'),
    )
    expect(codes(faces[0]!.bytes)).toEqual(codesOf('Hi '))
  })

  it("a new document's setting is Used characters", () => {
    expect(DEFAULT_FONT_EMBED_SETTING).toEqual({
      embed: false,
      scope: 'characters',
      families: null,
    })
  })

  it('a stored face is written back unchanged unless the text needs a character it lacks', async () => {
    const cut = (await embedFaces([use('Lora', { regular: 'abc' })], [], ON)).faces[0]!.bytes
    const stored: StoredFace[] = [{ family: 'Lora', style: 'regular', bytes: cut }]
    expect(await familyStatus('Lora', stored)).toBe('stored')
    const same = await embedFaces([use('Lora', { regular: 'cab' })], stored, ON)
    expect(same.faces).toEqual([{ family: 'Lora', style: 'regular', bytes: cut, stored: true }])
    // a new character the hosted font can give: the face is cut again
    const more = await embedFaces([use('Lora', { regular: 'abcz' })], stored, ON)
    expect(more.faces[0]!.stored).toBe(false)
    expect(codes(more.faces[0]!.bytes)).toEqual(codesOf('abcz '))
    // no source for the new character: the stored face stays as it is
    const own: StoredFace[] = [{ family: 'Stored Sans', style: 'regular', bytes: cut }]
    const kept = await embedFaces([use('Stored Sans', { regular: 'abcz' })], own, ON)
    expect(kept.faces).toEqual([
      { family: 'Stored Sans', style: 'regular', bytes: cut, stored: true },
    ])
  })

  it('an unreadable face is kept as a name and reported', async () => {
    const served = globalThis.fetch
    // the font files fail; the face lists and the subsetter still load
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
      String(input).endsWith('.woff2') ? { ok: false } : served(input),
    )
    const stored: StoredFace[] = [
      { family: 'Stored Sans', style: 'regular', bytes: repoFont('Carlito-Regular.ttf') },
    ]
    const uses = [use('Lora', { regular: 'Hi' }), use('Stored Sans', { regular: 'Hi' })]
    const { faces, kept } = await embedFaces(uses, stored, ON)
    expect(kept).toEqual([{ family: 'Lora', reason: 'unreadable' }])
    expect(faces.map((f) => [f.family, f.stored])).toEqual([['Stored Sans', true]])
  })
})
