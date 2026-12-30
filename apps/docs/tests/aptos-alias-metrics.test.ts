// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * Width contract of the Aptos aliases (fonts.css): Word renders Aptos with the
 * real font; the size-adjusted Carlito faces must reproduce its advances so
 * line breaks match. Truth = Word for Mac probe 2026-09-03, sums of per-char
 * origins at 12pt (pymupdf rawdict), expressed in em.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import * as opentype from 'opentype.js'
import { describe, expect, it } from 'vitest'
import { withLetterWidths } from '@gladoffice/fonts/letter-widths'
import { APTOS_BOX, APTOS_SCALE, APTOS_WIDTHS, usesAptos } from '../src/renderer/aptos-widths'

const css = readFileSync(join(__dirname, '../src/renderer/fonts/fonts.css'), 'utf8')
const FONT_DIR = join(__dirname, '../../../packages/ui/src/fonts')

interface Face {
  adjust: number
  ranges: Array<[number, number]> | null
  file: string
}

function facesOf(family: string, weight: string): Face[] {
  return [...css.matchAll(/@font-face\s*\{[^}]*\}/g)]
    .map((m) => m[0])
    .filter((f) => f.includes(`font-family: '${family}'`))
    .filter((f) => f.includes(`font-weight: ${weight}`) && f.includes('font-style: normal'))
    .map((f) => {
      const range = /unicode-range:\s*([^;]+);/.exec(f)?.[1]
      return {
        adjust: Number(/size-adjust:\s*([\d.]+)%/.exec(f)![1]) / 100,
        ranges: range
          ? range.split(',').map((r) => {
              const [a, b] = r.trim().replace('U+', '').split('-')
              return [parseInt(a, 16), parseInt(b ?? a, 16)] as [number, number]
            })
          : null,
        file: /Carlito-(\w+)\.woff2/.exec(f)![1],
      }
    })
}

const fonts = new Map<string, opentype.Font>()
function font(file: string): opentype.Font {
  let f = fonts.get(file)
  if (!f) {
    const buf = readFileSync(join(FONT_DIR, `Carlito-${file}.ttf`))
    f = opentype.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength))
    fonts.set(file, f)
  }
  return f
}

/** later faces win inside their unicode-range (CSS Fonts 4) */
function widthEm(text: string, faces: Face[]): number {
  let em = 0
  for (const ch of text) {
    const cp = ch.codePointAt(0)!
    const face = [...faces]
      .reverse()
      .find((f) => !f.ranges || f.ranges.some(([a, b]) => cp >= a && cp <= b))!
    const f = font(face.file)
    em += (f.charToGlyph(ch).advanceWidth! / f.unitsPerEm) * face.adjust
  }
  return em
}

const PANGRAM = 'The quick brown fox jumps over the lazy dog 0123456789'
const BODY =
  'I confirm that I am the beneficial owner (UBO) of the entity, and the Committee shall review all relevant documentation prior to approval.'

describe('Aptos GO reproduces Word Aptos advances', () => {
  const regular = facesOf('Aptos GO', 'normal')
  const bold = facesOf('Aptos GO', 'bold')

  it('declares general, digit and space faces for both weights', () => {
    for (const faces of [regular, bold]) {
      expect(faces.map((f) => f.ranges?.[0]?.[0] ?? null)).toEqual([null, 0x30, 0x20])
    }
  })

  it('pangram within 1.5% of Word (24.2718em regular, 25.3275em bold)', () => {
    expect(Math.abs(widthEm(PANGRAM, regular) / 24.2718 - 1)).toBeLessThan(0.015)
    expect(Math.abs(widthEm(PANGRAM, bold) / 25.3275 - 1)).toBeLessThan(0.015)
  })

  it('body sentence within 1.5% of Word (58.2748em)', () => {
    expect(Math.abs(widthEm(BODY, regular) / 58.2748 - 1)).toBeLessThan(0.015)
  })

  it('unscaled Carlito would miss by more than 3%', () => {
    const plain = [{ adjust: 1, ranges: null, file: 'Regular' }]
    expect(widthEm(BODY, plain) / 58.2748).toBeLessThan(0.97)
  })
})

describe('Aptos GO with the letter widths of Aptos', () => {
  const bytes = new Uint8Array(readFileSync(join(FONT_DIR, 'Carlito-Regular.ttf')))
  const face = opentype.parse(withLetterWidths(bytes, APTOS_SCALE, APTOS_WIDTHS)!.slice().buffer)
  const width = (text: string) =>
    [...text].reduce((em, ch) => em + face.charToGlyph(ch).advanceWidth! / face.unitsPerEm, 0)

  it('the pangram and the body sentence come within 0.5% of Word', () => {
    expect(Math.abs(width(PANGRAM) / 24.2718 - 1)).toBeLessThan(0.005)
    expect(Math.abs(width(BODY) / 58.2748 - 1)).toBeLessThan(0.005)
  })

  it('the line box is that of the cut for the space, as beside bold and italic text', () => {
    const css = readFileSync(join(__dirname, '../src/renderer/fonts/fonts.css'), 'utf8')
    const space = css
      .split('@font-face')
      .filter((rule) => rule.includes("'Aptos GO'") && rule.includes('U+0020'))
      .map((rule) => Number(/size-adjust: ([\d.]+)%/.exec(rule)![1]) / 100)
    expect(new Set(space)).toEqual(new Set([APTOS_BOX]))
    const plain = opentype.parse(bytes.slice().buffer)
    const boxed = opentype.parse(
      withLetterWidths(bytes, APTOS_SCALE, APTOS_WIDTHS, APTOS_BOX)!.slice().buffer,
    )
    for (const side of ['ascender', 'descender'] as const)
      expect(boxed[side] / boxed.unitsPerEm).toBeCloseTo(
        (plain[side] / plain.unitsPerEm) * APTOS_BOX,
        2,
      )
  })

  it('a document in Aptos is known by its default font or its font table', () => {
    expect(usesAptos({ docDefaults: { asciiFont: 'Aptos' } })).toBe(true)
    expect(usesAptos({ fontTable: [{ name: 'Aptos' }] })).toBe(true)
    expect(usesAptos({ docDefaults: { asciiFont: 'Calibri' } })).toBe(false)
  })
})

describe('Aptos Display GO reproduces Word Aptos Display advances', () => {
  it('pangram within 2% of Word (22.9488em)', () => {
    expect(
      Math.abs(widthEm(PANGRAM, facesOf('Aptos Display GO', 'normal')) / 22.9488 - 1),
    ).toBeLessThan(0.02)
  })
})
