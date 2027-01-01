// SPDX-License-Identifier: Apache-2.0
/**
 * The fonts of the CLI's design renderer (docs/spec/agent-editors.md, Render): GladOffice
 * fonts from their own files as data-URL @font-face rules, only the `unicode-range`
 * slices the document's characters need, so the page draws them as the app does.
 */
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fontFaceRule } from '@gladoffice/fonts/face-rule'
import type { HostedFaces, HostedFamily } from '@gladoffice/fonts/hosted'
import { metricCompatible } from '@gladoffice/fonts/metric-compatible'
import {
  documentFallbacks,
  documentFamilies,
  isGenericFamily,
} from '@gladoffice/artboard/fonts/loader'
import { captionFontPage } from '@gladoffice/artboard/export/hyperframes/captions'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import { officeFacesDir } from '../resources'
import type { Warning } from '../result'

/** The family a missing one is drawn in without a substitute (`fontStack`'s last resort). */
export const FONT_FALLBACK = 'sans-serif'

export function designFontFamilies(doc: ArtboardDocument): string[] {
  const caption = captionFontPage(doc)
  const texts = caption ? { pages: [...doc.pages, caption] } : doc
  const families = new Set([...documentFamilies(texts), ...documentFallbacks(texts)])
  return [...families]
    .filter((f) => f && !isGenericFamily(f))
    .sort((a, b) => a.localeCompare(b, 'en'))
}

function hostedFamilies(dir: string): Record<string, HostedFamily> {
  return JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')).families
}

/** The local faces shared by the renderer and the font guide. */
function* localFaces(dir: string, slug: string) {
  const path = join(dir, slug, 'faces.json')
  if (!existsSync(path)) return
  const { faces, ranges }: HostedFaces = JSON.parse(readFileSync(path, 'utf8'))
  for (const face of faces) {
    const file = join(dir, slug, face.file)
    if (statSync(file, { throwIfNoEntry: false })?.isFile()) yield { face, ranges, file }
  }
}

/** Families whose files are present in the local copy of the GladOffice catalogue. */
export function localHostedFamilies(dir: string | null): string[] {
  return dir
    ? Object.entries(hostedFamilies(dir))
        .filter(([, info]) => !localFaces(dir, info.slug).next().done)
        .map(([family]) => family)
        .sort((a, b) => a.localeCompare(b, 'en'))
    : []
}

/** The code points one `unicode-range` value covers, as [lo, hi] pairs. */
export function parseRanges(value: string): [number, number][] {
  return value.split(',').flatMap((part) => {
    const m = /U\+([0-9A-F?]+)(?:-([0-9A-F]+))?/i.exec(part.trim())
    if (!m) return []
    const lo = parseInt(m[1]!.replace(/\?/g, '0'), 16)
    const hi = m[2] ? parseInt(m[2], 16) : parseInt(m[1]!.replace(/\?/g, 'F'), 16)
    return [[lo, hi] as [number, number]]
  })
}

export function codePoints(text: string): Set<number> {
  const out = new Set<number>()
  for (const ch of text) out.add(ch.codePointAt(0)!)
  return out
}

/**
 * The @font-face rules for the `families` that are GladOffice fonts with files in `dir`,
 * each slice inlined only when it covers one of `chars`; and the families declared.
 */
export function hostedFaceRules(
  dir: string,
  families: string[],
  chars: Set<number>,
): { css: string; declared: string[] } {
  const hosted = hostedFamilies(dir)
  const rules: string[] = []
  const declared: string[] = []
  for (const family of families) {
    const info = hosted[family]
    if (!info) continue
    let any = false
    for (const { face, ranges, file } of localFaces(dir, info.slug)) {
      if (
        face.r !== undefined &&
        !parseRanges(ranges[face.r]!).some(([lo, hi]) => [...chars].some((c) => c >= lo && c <= hi))
      )
        continue
      const url = `data:font/woff2;base64,${readFileSync(file).toString('base64')}`
      rules.push(fontFaceRule(family, face, ranges, url))
      any = true
    }
    if (any) declared.push(family)
  }
  return { css: rules.join('\n'), declared }
}

const CUTS = [
  ['Regular', 400, false],
  ['Bold', 700, false],
  ['Italic', 400, true],
  ['BoldItalic', 700, true],
] as const

/** The rules that draw Office families in their metric-compatible faces, as the app does (artboard fonts/office.ts). */
export function officeFaceRules(families: string[]): string {
  return families
    .flatMap((family) => {
      const face = metricCompatible(family)?.replace(/ /g, '')
      if (!face) return []
      return CUTS.map(([cut, weight, italic]) => {
        const file = readFileSync(join(officeFacesDir(), `${face}-${cut}.woff2`))
        const url = `data:font/woff2;base64,${file.toString('base64')}`
        return fontFaceRule(family, { file: '', weight: [weight, weight], italic }, [], url)
      })
    })
    .join('\n')
}

/** What `render` says about a design's fonts (`detail.fonts`). */
export interface FontReport {
  gladoffice: string[]
  machine: string[]
  missing: { family: string; fallback: string }[]
}

/** The `font_missing` warning for a report's missing families, if any. */
export function missingFontWarning(report: FontReport): Warning | undefined {
  if (!report.missing.length) return undefined
  const names = report.missing.map((m) => `"${m.family}" → ${m.fallback}`).join(', ')
  return {
    code: 'font_missing',
    message: `Missing fonts were replaced (${names}). The design may look different.`,
    suggestion:
      'set a GladOffice font in fontFamily (the families of the style prompts and templates; `design check` warns of one that is not) or install the family, then render again',
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_FONT_WARNING_CODES = ['font_missing'] as const
