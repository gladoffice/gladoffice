// SPDX-License-Identifier: Apache-2.0
/**
 * The faces a PDF export embeds (export/pdf.ts; docs/spec/fonts.md, Exports). The text
 * per family and weight is read from the document before the pages render, and
 * `sfntBytes` gives subsets of the GladOffice font or of a granted, embeddable device font.
 * An Office family without device bytes draws in its metric-compatible face (office.ts).
 * A character an GladOffice font lacks the script of draws in its script fallback (fonts.md,
 * Script fallback; `usage` counts it there). CJK characters fall back to the GladOffice
 * Noto CJK families. Text with no face (a deck's
 * own fonts, a device font without bytes) stays in the page picture, in its own look;
 * those families are `missing`, for the export notice.
 */
import { HOSTED, sfntBytes, type SfntFace } from '@gladoffice/fonts'
import type { FaceChooser, FaceSource } from '@gladoffice/pdf-text'
import type { Page } from '../types'
import { isDeckFont } from './deck-fonts'
import { usage } from './embed'
import { OFFICE_FACES } from './office-files'
import { officeFamily } from './office'

export interface PdfFonts {
  /** the faces to try for an element's computed font, best first */
  choose: FaceChooser
  /** the bytes of the subset faces, by their `url` in `choose`'s sources */
  bytes: Map<string, Uint8Array>
  /** the families whose text stays in the page picture for want of bytes */
  missing: string[]
}

const CJK =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Bopomofo}\u3000-\u303f\uff00-\uffef]/u

/** The CJK fallback, in order: each takes the characters the ones before it lack. */
const CJK_FAMILIES = ['Noto Sans SC', 'Noto Sans TC', 'Noto Sans JP', 'Noto Sans KR']

const key = (family: string, weight: number) => `${family.toLowerCase()}\n${weight}`

/** The families of a computed `font-family`, unquoted. */
const familyList = (fontFamily: string) =>
  fontFamily.split(',').map((f) => f.trim().replace(/^["']|["']$/g, ''))

/** The faces a PDF of these pages draws its text in. */
export async function pdfFonts(pages: Page[]): Promise<PdfFonts> {
  const bytes = new Map<string, Uint8Array>()
  const own = new Map<string, FaceSource[]>()
  const missing: string[] = []
  const sources = (family: string, weight: number, faces: SfntFace[]) =>
    faces.map((face, i) => {
      // never fetched: the face loader reads these bytes
      const url = `gladoffice-sfnt:${encodeURIComponent(family)}/${weight}/${i}`
      bytes.set(url, face.bytes)
      return { url, bold: weight >= 600, italic: false }
    })

  const cjkChars = new Set<string>()
  for (const [family, u] of usage(pages)) {
    const text = String.fromCodePoint(...u.chars)
    for (const char of text) if (CJK.test(char)) cjkChars.add(char)
    // a deck's own face is drawn in the page picture, never swapped for a substitute
    if (isDeckFont(family)) {
      missing.push(family)
      continue
    }
    let carried = true
    for (const weight of u.weights) {
      const result = await sfntBytes(family, weight, text)
      if (result.ok) own.set(key(family, weight), sources(family, weight, result.faces))
      else if (!officeFamily(family)) carried = false
    }
    if (!carried) missing.push(family)
  }

  const cjk: FaceSource[] = []
  let rest = [...cjkChars].join('')
  for (const family of CJK_FAMILIES) {
    if (!rest || !HOSTED[family]) continue
    const result = await sfntBytes(family, 400, rest)
    if (!result.ok) continue
    cjk.push(...sources(family, 400, result.faces))
    const drawn = new Set(result.faces.flatMap((face) => [...face.text]))
    rest = [...rest].filter((char) => !drawn.has(char)).join('')
  }

  const choose: FaceChooser = (style) => {
    const weight = Number(style.fontWeight)
    const italic = style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique')
    const [family = '', ...rest] = familyList(style.fontFamily)
    if (isDeckFont(family)) return []
    // the script fallbacks the list names (an GladOffice font's), at the run's weight
    const fallbacks = rest.flatMap((f) => own.get(key(f, weight)) ?? [])
    // the subset faces are upright: italic text in them is drawn slanted, but an Office
    // family keeps its metric-compatible italic face
    const faces = own.get(key(family, weight))
    const office = officeFamily(family)
    if (faces && (!italic || !office)) return [...faces, ...fallbacks, ...cjk]
    if (!office) return []
    const bold = weight >= 600
    const face = OFFICE_FACES[office].find(
      ([w, s]) => w >= 600 === bold && (s === 'italic') === italic,
    )!
    return [{ url: face[2], bold, italic }, ...cjk]
  }
  return { choose, bytes, missing: missing.sort((a, b) => a.localeCompare(b)) }
}
