// SPDX-License-Identifier: Apache-2.0
/**
 * The faces a PDF export embeds (export/pdf.ts; docs/spec/fonts.md, Exports). The text
 * per family and weight is read from the document before the pages render, and
 * `sfntBytes` gives subsets of the GladOffice font or of a granted, embeddable device font.
 * An Office family without device bytes draws in its metric-compatible face (office.ts).
 * A character a GladOffice font lacks the script of draws in its script fallback (fonts.md,
 * Script fallback; `usage` counts it there). CJK characters fall back to the GladOffice
 * Noto CJK families. Text with no face (a deck's
 * own fonts, a device font without bytes) stays in the page picture, in its own look;
 * those families are `missing`, for the export notice.
 */
import { HOSTED, sfntBytes, type SfntFace } from '@gladoffice/fonts'
import type { FaceChooser, FaceSource } from '@gladoffice/pdf-text'
import type { Page } from '../types'
import { isDeckFont } from './deck-fonts'
import { instanceKey, usage, type FaceInstance } from './embed'
import { OFFICE_FACES } from './office-files'
import { officeFamily } from './office'

interface PdfFonts {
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

const key = (family: string, instance: FaceInstance) =>
  `${family.toLowerCase()}\n${instanceKey(instance)}`

/** The instance a computed style draws: weight, italic, width and variation settings. */
function styleInstance(style: CSSStyleDeclaration): FaceInstance {
  const variation: Record<string, number> = {}
  for (const [, tag, value] of (style.fontVariationSettings ?? '').matchAll(
    /["']([A-Za-z0-9]{4})["']\s+(-?[\d.]+(?:e-?\d+)?)/g,
  ))
    variation[tag!] = Number(value)
  const stretch = parseFloat(style.fontStretch)
  return {
    weight: Number(style.fontWeight),
    italic: style.fontStyle === 'italic' || style.fontStyle.startsWith('oblique'),
    // a keyword (older engines) or nothing reads as the normal width
    stretch: Number.isFinite(stretch) ? stretch : 100,
    ...(Object.keys(variation).length ? { variation } : {}),
  }
}

/** The families of a computed `font-family`, unquoted. */
const familyList = (fontFamily: string) =>
  fontFamily.split(',').map((f) => f.trim().replace(/^["']|["']$/g, ''))

/** The faces a PDF of these pages draws its text in. */
export async function pdfFonts(pages: Page[]): Promise<PdfFonts> {
  const bytes = new Map<string, Uint8Array>()
  const own = new Map<string, FaceSource[]>()
  const byWeight = new Map<string, FaceSource[]>()
  const missing: string[] = []
  const sources = (family: string, instance: FaceInstance, faces: SfntFace[]) =>
    faces.map((face, i) => {
      // never fetched: the face loader reads these bytes
      const url = `gladoffice-sfnt:${encodeURIComponent(family)}/${instance.weight}/${encodeURIComponent(instanceKey(instance))}/${i}`
      bytes.set(url, face.bytes)
      // a hosted italic face is drawn as it is; an upright one is slanted for italic text
      const italic = instance.italic && !!HOSTED[family]?.italic
      return { url, bold: instance.weight >= 600, italic }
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
    for (const instance of u.instances.values()) {
      const { weight, ...style } = instance
      const result = await sfntBytes(family, weight, text, style)
      if (!result.ok) {
        if (!officeFamily(family)) carried = false
        continue
      }
      const faces = sources(family, instance, result.faces)
      own.set(key(family, instance), faces)
      // text the model did not foresee (a style from elsewhere) draws at its weight
      const plain = `${family.toLowerCase()}\n${weight}`
      if (!byWeight.has(plain) || (!instance.italic && instance.stretch === 100))
        byWeight.set(plain, faces)
    }
    if (!carried) missing.push(family)
  }

  const cjk: FaceSource[] = []
  let rest = [...cjkChars].join('')
  for (const family of CJK_FAMILIES) {
    if (!rest || !HOSTED[family]) continue
    const result = await sfntBytes(family, 400, rest)
    if (!result.ok) continue
    const faces = sources(family, { weight: 400, italic: false, stretch: 100 }, result.faces)
    cjk.push(...faces.map((s) => ({ ...s, fallback: true })))
    const drawn = new Set(result.faces.flatMap((face) => [...face.text]))
    rest = [...rest].filter((char) => !drawn.has(char)).join('')
  }

  const choose: FaceChooser = (style) => {
    const instance = styleInstance(style)
    const { weight, italic } = instance
    const [family = '', ...rest] = familyList(style.fontFamily)
    if (isDeckFont(family)) return []
    // the script fallbacks the list names (a GladOffice font's), at the run's instance
    const find = (f: string) =>
      own.get(key(f, instance)) ?? byWeight.get(`${f.toLowerCase()}\n${weight}`)
    const fallbacks = rest.flatMap((f) => find(f) ?? []).map((s) => ({ ...s, fallback: true }))
    // italic text in an upright subset face is drawn slanted, but an Office family keeps
    // its metric-compatible italic face
    const faces = find(family)
    const office = officeFamily(family)
    if (faces && (!italic || !office)) return [...faces, ...fallbacks, ...cjk]
    if (!office) return []
    const bold = weight >= 600
    const face = OFFICE_FACES[office].find(
      ([w, s]) => w >= 600 === bold && (s === 'italic') === italic,
    )!
    return [{ url: face[2], bold, italic }, ...cjk]
  }
  return { choose, bytes, missing: missing.sort((a, b) => a.localeCompare(b, 'en')) }
}
