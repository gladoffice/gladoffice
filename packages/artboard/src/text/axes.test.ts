// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/editors.md, Font width and variable axes
import { resetDeviceFonts } from '@gladoffice/fonts'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { serveOwnOrigin } from '../../../fonts/tests/helpers'
import { textCss } from '../components/canvas/bridge'
import { collectFonts, embeddedFontCss } from '../fonts/embed'
import { parseGladOfficeFile, serializeDoc } from '../export/gladoffice-file'
import { pageToSvg } from '../export/svg'
import { createDocument, createText } from '../utils/factory'
import { runCss } from './dom'
import { axesCss, cleanVariation, isFontStretch } from './axes'
import { styleRange } from './runs'

beforeEach(() => {
  serveOwnOrigin()
  resetDeviceFonts()
})
afterEach(() => vi.unstubAllGlobals())

it('font width and axes reach the text CSS of the box and its runs', () => {
  const el = createText({
    text: 'Wide text',
    fontFamily: 'Recursive',
    fontStretch: 125,
    fontVariation: { MONO: 1, CASL: 0.5, slnt: -8 },
  })
  const css = textCss(el)
  expect(css).toContain('font-stretch:125%')
  expect(css).toContain('font-variation-settings:"CASL" 0.5,"MONO" 1,"slnt" -8')
  // optical sizes are never automatic: the same instance as the PDF's subsets
  expect(css).toContain('font-optical-sizing:none')
  const plain = textCss(createText({ text: 'x' }))
  expect(plain).not.toContain('font-stretch')
  expect(plain).not.toContain('font-variation-settings')
  expect(plain).toContain('font-optical-sizing:none')
  styleRange(el, 0, 4, { fontStretch: 75 })
  expect(runCss(el, el.paragraphs![0]!.runs[0]!)).toContain('font-stretch:75%')
  expect(runCss(el, el.paragraphs![0]!.runs[1]!)).not.toContain('font-stretch')
  expect(axesCss({ fontStretch: 100 })).toEqual([])
})

it('runs keep font width canonical', () => {
  const el = createText({ text: 'abc def' })
  styleRange(el, 0, 3, { fontStretch: 100 })
  expect(el.paragraphs).toBeUndefined()
  styleRange(el, 0, 3, { fontStretch: 120 })
  expect(el.paragraphs![0]!.runs[0]).toEqual({ text: 'abc', fontStretch: 120 })
  styleRange(el, 0, 7, { fontStretch: 120 })
  expect(el.fontStretch).toBe(120)
  expect(el.paragraphs).toBeUndefined()
})

it("a file's font width and axes are kept when valid and dropped otherwise", () => {
  expect(isFontStretch(50)).toBe(true)
  expect(isFontStretch(200)).toBe(true)
  expect(isFontStretch(201)).toBe(false)
  expect(isFontStretch('125%')).toBe(false)
  expect(cleanVariation({ CASL: 1, wght: 300, wdth: 80, ital: 1, 'x;y}': 2, MONO: 'a' })).toEqual({
    CASL: 1,
  })
  expect(cleanVariation({ wght: 300 })).toBeUndefined()
  expect(cleanVariation('opsz 72')).toBeUndefined()

  const doc = createDocument({ width: 800, height: 600 })
  const good = createText({
    text: 'Good',
    fontFamily: 'Recursive',
    fontStretch: 125,
    fontVariation: { CASL: 1, slnt: -8 },
  })
  const bad = createText({ text: 'Bad bad', fontFamily: 'Archivo' }) as unknown as Record<
    string,
    unknown
  >
  Object.assign(bad, {
    fontStretch: 400,
    fontVariation: { 'a;b}': 1, wght: 2 },
    paragraphs: [
      {
        runs: [
          { text: 'Bad', fontStretch: 'wide' },
          { text: ' bad', fontStretch: 80 },
        ],
      },
    ],
  })
  doc.pages[0]!.elements = [good, bad as never]
  const [g, b] = parseGladOfficeFile(serializeDoc(doc)).pages[0]!.elements as unknown as Record<
    string,
    unknown
  >[]
  expect(g!.fontStretch).toBe(125)
  expect(g!.fontVariation).toEqual({ CASL: 1, slnt: -8 })
  expect(b!.fontStretch).toBeUndefined()
  expect(b!.fontVariation).toBeUndefined()
  expect(b!.paragraphs).toEqual([{ runs: [{ text: 'Bad' }, { text: ' bad', fontStretch: 80 }] }])
})

it('svg export writes font-stretch and variation settings', () => {
  const doc = createDocument({ width: 800, height: 600 })
  const el = createText({
    text: 'Wide words',
    fontFamily: 'Archivo',
    fontStretch: 125,
    fontVariation: { opsz: 72 },
  })
  styleRange(el, 0, 4, { fontStretch: 62 })
  doc.pages[0]!.elements = [el]
  const svg = pageToSvg(doc, 0)
  expect(svg).toContain('font-stretch="125%"')
  expect(svg).toContain('font-stretch="62%"')
  expect(svg).toContain('font-variation-settings:&quot;opsz&quot; 72')
})

it('html export declares italic and width faces', { timeout: 30_000 }, async () => {
  const doc = createDocument({ width: 800, height: 600 })
  doc.pages[0]!.elements = [
    createText({ text: 'Wide', fontFamily: 'Archivo', fontWeight: 900, fontStretch: 125 }),
    createText({ text: 'Slanted', fontFamily: 'Archivo', italic: true, y: 200 }),
  ]
  const { fonts, missing } = await collectFonts(doc.pages)
  expect(missing).toEqual([])
  const css = embeddedFontCss(fonts, (f) => f.path)
  const rules = css.split('\n')
  // the Latin file of each style: upright for "Wide", italic for "Slanted"
  expect(rules.filter((r) => r.includes('font-style:italic')).length).toBeGreaterThan(0)
  expect(rules.filter((r) => r.includes('font-style:normal')).length).toBeGreaterThan(0)
  for (const rule of rules) expect(rule).toContain('font-stretch:62% 125%;')
})
