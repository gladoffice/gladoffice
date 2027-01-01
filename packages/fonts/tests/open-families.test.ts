// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/fonts.md, Ten families for the picker
/// <reference types="node" />
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadFontkit } from '@gladoffice/pdf-text'
import { fontInfo, searchFonts } from '../src/catalog'
import { HOSTED, type HostedFaces, type HostedFamily } from '../src/hosted'
import { previewable } from '../src/loader'
import { sfntBytes, type SfntStyle } from '../src/sfnt-bytes'
import { fontSite } from '../src/sites.mjs'
import { serveOwnOrigin, tables } from './helpers'

const PACKAGE = join(dirname(fileURLToPath(import.meta.url)), '..')
const read = (...path: string[]) => readFileSync(join(PACKAGE, ...path))
const facesOf = (slug: string) =>
  JSON.parse(read('hosted', slug, 'faces.json').toString()) as HostedFaces

beforeEach(() => void serveOwnOrigin())
afterEach(() => vi.unstubAllGlobals())

const hundreds = (from: number, to: number) =>
  Array.from({ length: (to - from) / 100 + 1 }, (_, i) => from + 100 * i)

type Facts = Pick<HostedFamily, 'category' | 'weights' | 'axes' | 'italic'>
const FAMILIES: Record<string, Facts> = {
  Allo: { category: 'sans', weights: hundreds(100, 900), axes: { ROND: [0, 100] } },
  'Google Sans': { category: 'sans', weights: hundreds(400, 700), italic: true },
  'Google Sans Flex': {
    category: 'sans',
    weights: [1, ...hundreds(100, 1000)],
    axes: { ROND: [0, 100], wdth: [25, 151] },
  },
  'Google Sans Code': { category: 'mono', weights: hundreds(300, 800), italic: true },
  'TikTok Sans': { category: 'sans', weights: hundreds(300, 900), axes: { wdth: [75, 150] } },
  'Geist Pixel': { category: 'display', weights: [400], axes: { ELSH: [0, 100] } },
  'Geist Serif': { category: 'serif', weights: [400], axes: { ELSH: [0, 100] } },
  'Maple Mono': { category: 'mono', weights: hundreds(100, 800), italic: true },
  Redaction: { category: 'serif', weights: [400, 700], italic: true },
  Firjar: { category: 'sans', weights: hundreds(100, 800), axes: { wdth: [75, 125] } },
}
const LOCAL = { Allo: 'allo', 'Geist Serif': 'geist-serif', 'Maple Mono': 'maple-mono' }

it.each(Object.entries(FAMILIES))(
  '%s is hosted on font1 with its weights, axes and OFL text',
  (family, facts) => {
    const info = HOSTED[family]!
    expect(info, family).toBeDefined()
    const { category, weights, axes, italic } = info
    expect({ category, weights, axes, italic }).toEqual({
      axes: undefined,
      italic: undefined,
      ...facts,
    })
    expect(fontSite(info.slug)).toBe(1)
    expect(info.license).toBe('OFL-1.1')
    const license = read('hosted', info.slug, info.licenseFile).toString()
    expect(license).toContain('SIL Open Font License, Version 1.1')
    expect(license.slice(0, license.indexOf('PREAMBLE'))).toMatch(/^Copyright .*20\d\d/m)
    // none reserves a name, so a slice may keep it (fonts.md, Fetching hosted fonts)
    expect(license.slice(0, license.indexOf('PREAMBLE'))).not.toMatch(/reserved font name/i)
    const { faces } = facesOf(info.slug)
    expect(faces.every((face) => face.r !== undefined)).toBe(true)
    expect(faces.some((face) => face.italic)).toBe(!!italic)
    expect(info.subsets).toEqual(expect.arrayContaining(['latin', 'latin-ext']))
    expect(info.subsets.some((s) => /^(chinese|japanese|korean)/.test(s))).toBe(false)
  },
)

it('the picker lists the ten families under their category and script, each with a preview', () => {
  for (const [family, { category }] of Object.entries(FAMILIES)) {
    expect(searchFonts(family, category).map((f) => f.f)).toContain(family)
    expect(previewable(family), family).toBe(true)
  }
  expect(fontInfo('Firjar')!.s).toContain('arabic')
  // its italic Arabic file has no letters: Arabic text takes the script's fallback font
  expect(fontInfo('Google Sans')!.s).not.toContain('arabic')
  for (const family of ['Allo', 'Google Sans', 'TikTok Sans', 'Geist Serif', 'Maple Mono'])
    expect(fontInfo(family)!.s, family).toContain('vietnamese')
})

it('a script Google serves only shared marks for is not listed', () => {
  const marksOnly = /^(adlam|canadian-aboriginal|cherokee|nushu|old-permic|syriac|tifinagh)$/
  for (const family of Object.keys(FAMILIES))
    expect(
      HOSTED[family]!.subsets.filter((s) => marksOnly.test(s)),
      family,
    ).toEqual([])
})

it('the families Google does not serve are sliced from pinned releases', () => {
  for (const [family, recipe] of Object.entries(LOCAL)) {
    const profile = JSON.parse(read('tools', `${recipe}.json`).toString())
    const info = HOSTED[family]!
    expect(info.source).toMatchObject({
      url: profile.source,
      version: profile.version,
      files: profile.families[0].fonts,
    })
    expect(profile.archive.sha256).toMatch(/^[a-f0-9]{64}$/)
    const license = read('hosted', info.slug, info.licenseFile)
    expect(createHash('sha256').update(license).digest('hex')).toBe(profile.licenseSha256)
  }
})

it.each(Object.keys(FAMILIES))(
  '%s exports glyph-complete subsets at its weights',
  async (family) => {
    const fontkit = await loadFontkit()
    const { weights, italic } = FAMILIES[family]!
    const text = `Handgloves 0123 ÀÉŐß${fontInfo(family)!.s.includes('arabic') ? ' سلام' : ''}`
    const styles: [number, SfntStyle][] = [
      [weights.includes(400) ? 400 : weights[0]!, {}],
      [weights.at(-1)!, {}],
      ...(italic ? [[400, { italic: true }] as [number, SfntStyle]] : []),
    ]
    for (const [weight, style] of styles) {
      const result = await sfntBytes(family, weight, text, style)
      if (!result.ok) throw new Error(result.reason)
      expect(new Set(result.faces.flatMap((f) => [...f.text]))).toEqual(new Set(text))
      for (const face of result.faces) {
        expect(tables(face.bytes).has('fvar')).toBe(false)
        const font = fontkit.create(face.bytes)
        // shaped as the command line draws it; Allo's fractions use a reverse chaining lookup
        expect(font.layout(face.text).glyphs.length).toBeGreaterThan(0)
        if (style.italic) expect(font.italicAngle).toBeLessThan(0)
        for (const ch of face.text.replace(/\s/g, ''))
          expect(
            font.glyphForCodePoint(ch.codePointAt(0)!).path.toSVG().length,
            ch,
          ).toBeGreaterThan(0)
      }
    }
  },
  60_000,
)
