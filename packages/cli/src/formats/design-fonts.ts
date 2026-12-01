// SPDX-License-Identifier: Apache-2.0
/**
 * The fonts of the CLI's design renderer (docs/spec/agent-editors.md, Render): GladOffice
 * fonts from their own files as data-URL @font-face rules, only the `unicode-range`
 * slices the document's characters need, so the page draws them as the app does.
 */
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fontFaceRule } from '@gladoffice/fonts/face-rule'
import { HOSTED, type HostedFaces, type HostedFamily } from '@gladoffice/fonts/hosted'
import {
  documentFallbacks,
  documentFamilies,
  isGenericFamily,
} from '@gladoffice/artboard/fonts/loader'
import { captionFontPage } from '@gladoffice/artboard/export/hyperframes/captions'
import type { ArtboardDocument } from '@gladoffice/artboard/types'
import type { Warning } from '../result'

/** The family a missing one is drawn in (`fontStack`'s last resort). */
export const FONT_FALLBACK = 'sans-serif'

export function designFontFamilies(doc: ArtboardDocument): string[] {
  const caption = captionFontPage(doc)
  const texts = caption ? { pages: [...doc.pages, caption] } : doc
  const families = new Set([...documentFamilies(texts), ...documentFallbacks(texts)])
  return [...families].filter((f) => f && !isGenericFamily(f)).sort((a, b) => a.localeCompare(b))
}

/** Families whose files are present in the local copy of the GladOffice catalogue. */
export function localHostedFamilies(dir: string | null): string[] {
  return dir
    ? Object.entries(HOSTED)
        .filter(([, info]) => existsSync(join(dir, info.slug, 'faces.json')))
        .map(([family]) => family)
        .sort((a, b) => a.localeCompare(b))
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

/** Every code point in `text`. */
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
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as {
    families: Record<string, HostedFamily>
  }
  const rules: string[] = []
  const declared: string[] = []
  for (const family of families) {
    const info = manifest.families[family]
    const facesPath = info && join(dir, info.slug, 'faces.json')
    if (!facesPath || !existsSync(facesPath)) continue
    const faces = JSON.parse(readFileSync(facesPath, 'utf8')) as HostedFaces
    const ranges = faces.ranges.map(parseRanges)
    const covers = (r: number | undefined) =>
      r === undefined || ranges[r]!.some(([lo, hi]) => [...chars].some((c) => c >= lo && c <= hi))
    let any = false
    for (const face of faces.faces) {
      if (!covers(face.r)) continue
      const file = join(dir, info.slug, face.file)
      if (!existsSync(file)) continue
      const url = `data:font/woff2;base64,${readFileSync(file).toString('base64')}`
      rules.push(fontFaceRule(family, face, faces.ranges, url))
      any = true
    }
    if (any) declared.push(family)
  }
  return { css: rules.join('\n'), declared }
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
  const names = report.missing.map((m) => `"${m.family}"`).join(', ')
  return {
    code: 'font_missing',
    message: `${names} ${report.missing.length === 1 ? 'is' : 'are'} neither a GladOffice font nor installed on this machine, so the picture draws ${report.missing.length === 1 ? 'it' : 'them'} in ${FONT_FALLBACK}: line breaks, widths and the look differ from the design`,
    suggestion:
      'set a GladOffice font in fontFamily (the families of the style prompts and templates; `design check` warns of one that is not) or install the family, then render again',
  }
}

/** The warning and issue codes this module gives (docs/spec/agent-connector.md, Op names and compatibility). */
export const DESIGN_FONT_WARNING_CODES = ['font_missing'] as const
