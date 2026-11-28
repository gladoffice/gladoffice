// SPDX-License-Identifier: Apache-2.0
// From the design editor (Apache-2.0, same author as GladOffice); see NOTICE.
import {
  HOSTED,
  declareFontFaces,
  ensureFont as ensureGladOfficeFont,
  probeDeviceFonts,
} from '@gladoffice/fonts'
import { fallbackFamilies } from '@gladoffice/fonts/fallback'
import { isDeckFont } from './deck-fonts'
import type { CanvasElement, Page, TextElement } from '../types'
import { allRuns, resolveStyle, textFamilies } from '../text/runs'
import { tableTexts } from '../utils/table'
import { hasOfficeFace, officeFaceRules, officeFamily } from './office'
import type { FontSubstitution } from '@gladoffice/platform'

/**
 * The fonts a design draws with: a deck's own faces (deck-fonts.ts) win, then the GladOffice
 * fonts (@gladoffice/fonts), then the device's own faces, then the metric-compatible faces
 * of Office families that are not installed (office.ts), declared in the same
 * stylesheet. Other names are left to the system.
 */

const officeRequested = new Map<string, Promise<void>>()

/** Ensure a GladOffice family, or an Office family's metric-compatible face, is available. */
export function ensureFont(family: string): Promise<void> {
  if (!family || isDeckFont(family)) return Promise.resolve()
  if (HOSTED[family]) return ensureGladOfficeFont(family)
  if (!hasOfficeFace(family)) return Promise.resolve()
  let pending = officeRequested.get(family)
  if (!pending) {
    // an installed Office family draws in its own face (docs/spec/fonts.md)
    pending = probeDeviceFonts([family])
      .then(async ([installed]) => {
        if (!installed) await declareFontFaces(await officeFaceRules(family))
      })
      .catch(() => {
        // offline or a stale build: try again on the next use
        officeRequested.delete(family)
      })
    officeRequested.set(family, pending)
  }
  return pending
}

/** Every font family the pages' text uses. */
export function documentFamilies(doc: { pages: Page[] }): Set<string> {
  const families = new Set<string>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') for (const f of textFamilies(el)) families.add(f)
      if (el.type === 'form') families.add(el.fontFamily)
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
      if (el.type === 'chart' && el.chart.fontFamily) families.add(el.chart.fontFamily)
    }
  }
  doc.pages.forEach((p) => visit(p.elements))
  return families
}

/**
 * The script fallbacks a text box's runs need: GladOffice fonts that draw the scripts its
 * own families lack (docs/spec/fonts.md, Script fallback). Not fonts the user chose.
 */
export function textFallbacks(el: TextElement): string[] {
  const out = new Set<string>()
  for (const run of allRuns(el))
    for (const f of fallbackFamilies(resolveStyle(el, run).fontFamily, run.text)) out.add(f)
  return [...out]
}

/** The script fallbacks the pages' text needs (`textFallbacks`). */
export function documentFallbacks(doc: { pages: Page[] }): Set<string> {
  const out = new Set<string>()
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') for (const f of textFallbacks(el)) out.add(f)
      if (el.type === 'form')
        for (const f of fallbackFamilies(
          el.fontFamily,
          [el.label, el.value, el.placeholder, ...el.options].join(' '),
        ))
          out.add(f)
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
    }
  }
  doc.pages.forEach((p) => visit(p.elements))
  return out
}

const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui'])

/** A CSS generic family: the browser's choice, never a font a document names. */
export const isGenericFamily = (family: string): boolean => GENERIC.has(family.toLowerCase())

const OFFICE_FACE_NAMES = {
  carlito: 'Carlito',
  caladea: 'Caladea',
  sans: 'Liberation Sans',
  serif: 'Liberation Serif',
  mono: 'Liberation Mono',
} as const

/**
 * The families the pages name that draw here in another face (docs/spec/fonts.md, Font
 * substitution notice): not a deck's own font, a GladOffice font nor installed (probed
 * without a prompt, or listed once Local Font Access is granted). An Office family with a
 * face of its own (Calibri Light: Carlito) names that face; the others the browser picks.
 */
export async function deckFontSubstitutions(doc: { pages: Page[] }): Promise<FontSubstitution[]> {
  const names = [...documentFamilies(doc)].filter((f) => f && !isGenericFamily(f))
  if (!names.length) return []
  const { fontSubstitutions, ownFaces } = await import('@gladoffice/fonts/substitution')
  const own = await ownFaces(names, isDeckFont)
  return fontSubstitutions(names, {
    own,
    fallback: (f) => {
      const face = officeFamily(f)
      return face && OFFICE_FACE_NAMES[face]
    },
  })
}

/** Walk pages and request every font they use, and the script fallbacks their text needs. */
export function ensureDocumentFonts(doc: { pages: Page[] }): Promise<void> {
  const families = new Set([...documentFamilies(doc), ...documentFallbacks(doc)])
  return Promise.all([...families].map(ensureFont)).then(() => undefined)
}

/** Resolve when the browser has loaded (or failed) currently-pending fonts. */
export function fontsSettled(): Promise<unknown> {
  return document.fonts.ready.catch(() => undefined)
}

const familyName = (name: string): string => name.replace(/^["']|["']$/g, '').toLowerCase()
const faceKey = (
  face: Pick<FontFace, 'family' | 'weight' | 'style' | 'stretch' | 'unicodeRange'>,
): string =>
  [familyName(face.family), face.weight, face.style, face.stretch, face.unicodeRange]
    .map((value) => value.replace(/\s/g, '').toLowerCase())
    .join('|')

let retries = 0

/**
 * An @font-face rule re-declared for retry `n`. Firefox keeps the failed face of an
 * identical rule, so every src URL gets a fresh fragment, which changes no request.
 */
export const retryRule = (cssText: string, n: number) =>
  cssText.replace(/url\("([^"#]*)(?:#[^"]*)?"\)/g, (_, url: string) => `url("${url}#retry-${n}")`)

/** Re-create failed CSS faces: calling load() on an errored FontFace never retries it. */
export async function retryDocumentFonts(doc: { pages: Page[] }): Promise<string[]> {
  await fontsSettled()
  const used = new Set([...documentFamilies(doc), ...documentFallbacks(doc)].map(familyName))
  const before = new Set(document.fonts)
  const failed = new Set(
    [...before]
      .filter((face) => face.status === 'error' && used.has(familyName(face.family)))
      .map(faceKey),
  )
  if (!failed.size) return []
  // Font rules are top-level, same-origin CSS, including the Office aliases.
  for (const sheet of document.styleSheets) {
    for (let i = 0; i < sheet.cssRules.length; i++) {
      const rule = sheet.cssRules[i]!
      if (rule.type !== CSSRule.FONT_FACE_RULE) continue
      const style = (rule as CSSFontFaceRule).style
      const key = faceKey({
        family: style.getPropertyValue('font-family'),
        weight: style.getPropertyValue('font-weight') || 'normal',
        style: style.getPropertyValue('font-style') || 'normal',
        stretch: style.getPropertyValue('font-stretch') || 'normal',
        unicodeRange: style.getPropertyValue('unicode-range') || 'U+0-10FFFF',
      })
      if (!failed.has(key)) continue
      const text = retryRule(rule.cssText, ++retries)
      sheet.deleteRule(i)
      sheet.insertRule(text, i)
    }
  }
  await Promise.allSettled(
    [...document.fonts]
      .filter((face) => !before.has(face) && failed.has(faceKey(face)))
      .map((face) => face.load()),
  )
  return [
    ...new Set(
      [...document.fonts]
        .filter((face) => face.status === 'error' && used.has(familyName(face.family)))
        .map((face) => face.family.replace(/^["']|["']$/g, '')),
    ),
  ].sort()
}
