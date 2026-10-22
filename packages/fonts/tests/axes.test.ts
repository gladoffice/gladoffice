// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/fonts.md, Italics and variable axes
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadFontkit } from '@gladoffice/pdf-text'
import { HOSTED, type HostedFace } from '../src/hosted'
import { ensureFont, facesForWeight, fontFaceRule } from '../src/loader'
import { sfntBytes, type SfntStyle } from '../src/sfnt-bytes'
import { widthFamily } from '../src/width'
import { serveOwnOrigin, tables } from './helpers'

beforeEach(() => void serveOwnOrigin())
afterEach(() => {
  vi.unstubAllGlobals()
  Reflect.deleteProperty(document, 'fonts')
})

const face = (weight: [number, number], extra: Partial<HostedFace> = {}): HostedFace => ({
  weight,
  file: `${weight.join('-')}${extra.italic ? 'i' : ''}.woff2`,
  sha256: '',
  ...extra,
})

it('an italic face is declared with font-style italic and a width face with its stretch range', () => {
  const rule = fontFaceRule(
    'Archivo',
    face([100, 900], { italic: true, stretch: [62, 125], r: 0 }),
    ['U+0000-00FF'],
    '/fonts/archivo/a.woff2',
  )
  expect(rule).toContain('font-style:italic;')
  expect(rule).toContain('font-weight:100 900;')
  expect(rule).toContain('font-stretch:62% 125%;')
  const upright = fontFaceRule('Lora', face([400, 400]), [], '/fonts/lora/b.woff2')
  expect(upright).toContain('font-style:normal;')
  expect(upright).not.toContain('font-stretch')
})

it('faces for a weight follow the style: italic faces for italic text, upright otherwise', () => {
  const upright = face([400, 700])
  const italic = face([400, 400], { italic: true })
  expect(facesForWeight([upright, italic], 700)).toEqual([upright])
  // the nearest italic weight, as CSS matches within the style
  expect(facesForWeight([upright, italic], 700, true)).toEqual([italic])
  // a family without italics slants its upright face
  expect(facesForWeight([upright], 400, true)).toEqual([upright])
})

it('the manifest records hosted axes and italics', () => {
  expect(HOSTED.Archivo!.axes).toEqual({ wdth: [62, 125] })
  expect(HOSTED.Archivo!.italic).toBe(true)
  expect(HOSTED.Recursive!.axes).toMatchObject({ MONO: [0, 1], CASL: [0, 1], slnt: [-15, 0] })
  expect(HOSTED.Fraunces!.axes).toMatchObject({ opsz: [9, 144], SOFT: [0, 100] })
  // the Noto script families stay at their normal width
  expect(HOSTED['Noto Sans']!.axes).toBeUndefined()
  for (const family of ['Anybody', 'League Gothic', 'B612', 'Spline Sans Mono', 'Cormorant SC'])
    expect(HOSTED[family], family).toBeDefined()
})

it('italic text waits for the italic faces', async () => {
  const load = vi.fn(async () => [])
  Object.defineProperty(document, 'fonts', { value: { load }, configurable: true })
  await ensureFont('Cardo', 400, 'Ab', true)
  expect(load).toHaveBeenCalledWith('italic 400 16px "Cardo"', 'Ab')
})

const advance = async (family: string, weight: number, char: string, style?: SfntStyle) => {
  const fontkit = await loadFontkit()
  const result = await sfntBytes(family, weight, char, style)
  if (!result.ok) throw new Error(result.reason)
  const bytes = result.faces[0]!.bytes
  expect(tables(bytes).has('fvar')).toBe(false)
  const font = fontkit.create(bytes)
  return { width: font.glyphForCodePoint(char.codePointAt(0)!).advanceWidth, font }
}

it("a PDF subset is pinned to the text's width and axes", async () => {
  const normal = await advance('Archivo', 700, 'H')
  const wide = await advance('Archivo', 700, 'H', { stretch: 125 })
  const narrow = await advance('Archivo', 700, 'H', { stretch: 62 })
  expect(wide.width).toBeGreaterThan(normal.width * 1.1)
  expect(narrow.width).toBeLessThan(normal.width * 0.9)
  // CSS clamps font-stretch to the face's range
  expect((await advance('Archivo', 700, 'H', { stretch: 200 })).width).toBe(wide.width)
  // an italic face of its own
  const italic = await advance('Archivo', 400, 'H', { italic: true })
  expect(italic.font.italicAngle).toBeLessThan(0)
  expect((await advance('Archivo', 400, 'H')).font.italicAngle).toBe(0)
  // Recursive's MONO axis: every letter as wide as the others
  const [i, m] = await Promise.all(
    ['i', 'm'].map((c) => advance('Recursive', 400, c, { variation: { MONO: 1 } })),
  )
  expect(i!.width).toBe(m!.width)
  const [si, sm] = await Promise.all(['i', 'm'].map((c) => advance('Recursive', 400, c)))
  expect(si!.width).toBeLessThan(sm!.width)
}, 60_000)

it('pptx export names a hosted width sibling or leaves the width out', () => {
  expect(widthFamily('Archivo')).toBe('Archivo')
  expect(widthFamily('Archivo', 80)).toBe('Archivo Narrow')
  expect(widthFamily('Archivo', 95)).toBe('Archivo')
  expect(widthFamily('Archivo', 125)).toBe('Archivo')
  expect(widthFamily('Barlow', 75)).toBe('Barlow Condensed')
  expect(widthFamily('Barlow', 87)).toBe('Barlow Semi Condensed')
  expect(widthFamily('Anybody', 50)).toBe('Anybody')
  for (const family of ['Archivo Narrow', 'Barlow Condensed', 'Roboto Condensed', 'PT Sans Narrow'])
    expect(HOSTED[family], family).toBeDefined()
})
