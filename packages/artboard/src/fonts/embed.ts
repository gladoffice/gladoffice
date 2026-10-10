// SPDX-License-Identifier: Apache-2.0
import { tableTexts } from '../utils/table'
import type { CanvasElement, Page } from '../types'
import { HOSTED, type HostedFace } from './hosted'
import { familyFaces, fontFaceRule } from './loader'
import { allRuns, resolveStyle } from '../text/runs'

/** A font file an export carries, with the rule that declares it. */
export interface EmbeddedFont {
  family: string
  slug: string
  file: string
  face: HostedFace
  /** the face's unicode-range (absent for a whole face) */
  range?: string
  bytes: Uint8Array
}

/** A license file to ship next to the fonts of a family. */
export interface EmbeddedLicense {
  slug: string
  file: string
  bytes: Uint8Array
}

/** Text and weights per family on the given pages (each run counts in its own font). */
export function usage(pages: Page[]): Map<string, { weights: Set<number>; chars: Set<number> }> {
  const out = new Map<string, { weights: Set<number>; chars: Set<number> }>()
  const add = (family: string, weight: number, text: string) => {
    if (!HOSTED[family]) return
    let u = out.get(family)
    if (!u) out.set(family, (u = { weights: new Set(), chars: new Set() }))
    u.weights.add(weight)
    for (const ch of text) u.chars.add(ch.codePointAt(0)!)
  }
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') {
        // plain text and list markers render in the base font
        if (!el.paragraphs) add(el.fontFamily, el.fontWeight, el.text)
        else if (el.listStyle && el.listStyle !== 'none')
          add(el.fontFamily, el.fontWeight, '•0123456789.')
        for (const run of el.paragraphs ? allRuns(el) : []) {
          const s = resolveStyle(el, run)
          add(s.fontFamily, s.fontWeight, run.text)
        }
      }
      if (el.type === 'group') visit(el.children)
      if (el.type === 'table') visit(tableTexts(el))
      if (el.type === 'chart' && el.chart.fontFamily) {
        const c = el.chart
        const text = [c.title, c.axisTitles?.category, c.axisTitles?.value, ...c.categories]
          .concat(c.series.map((s) => s.name))
          .join(' ')
        add(c.fontFamily!, 400, `${text} 0123456789.,-%`)
        add(c.fontFamily!, 700, c.title ?? '')
      }
    }
  }
  for (const p of pages) visit(p.elements)
  return out
}

/** Does a unicode-range value cover any of these code points? */
function rangeCovers(range: string, chars: Set<number>): boolean {
  const spans = range.split(',').map((part) => {
    const [a, b] = part.trim().replace(/^U\+/i, '').split('-')
    if (a.includes('?'))
      return [parseInt(a.replace(/\?/g, '0'), 16), parseInt(a.replace(/\?/g, 'F'), 16)]
    return [parseInt(a, 16), parseInt(b ?? a, 16)]
  })
  for (const cp of chars) if (spans.some(([lo, hi]) => cp >= lo && cp <= hi)) return true
  return false
}

/** The face a weight renders with: the one covering it, else the nearest. */
function faceFor(faces: HostedFace[], weight: number): HostedFace[] {
  const covering = faces.filter((f) => f.weight[0] <= weight && weight <= f.weight[1])
  if (covering.length) return covering
  const dist = (f: HostedFace) =>
    Math.min(Math.abs(f.weight[0] - weight), Math.abs(f.weight[1] - weight))
  const best = Math.min(...faces.map(dist))
  return faces.filter((f) => dist(f) === best)
}

/**
 * The font files a set of pages needs: for every self-hosted family, the faces of the
 * weights used whose unicode-range covers the text. Files come from our own origin.
 */
export async function collectFonts(
  pages: Page[],
): Promise<{ fonts: EmbeddedFont[]; licenses: EmbeddedLicense[] }> {
  const { fontFileUrl } = await import('./urls')
  const fonts: EmbeddedFont[] = []
  const licenses: EmbeddedLicense[] = []
  // a font that cannot be read (offline, stale build) is left out; the export still works
  const fetchBytes = async (url: string | undefined) => {
    if (!url) return null
    try {
      const res = await fetch(url)
      return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
    } catch {
      return null
    }
  }
  for (const [family, u] of usage(pages)) {
    const info = HOSTED[family]
    const list = await familyFaces(family)
    if (!list) continue
    const wanted = new Set<HostedFace>()
    for (const w of u.weights) for (const f of faceFor(list.faces, w)) wanted.add(f)
    const picked = [...wanted].filter(
      (f) => f.r === undefined || rangeCovers(list.ranges[f.r], u.chars),
    )
    const got = await Promise.all(picked.map((f) => fetchBytes(fontFileUrl(info.slug, f.file))))
    picked.forEach((face, i) => {
      const bytes = got[i]
      if (bytes)
        fonts.push({
          family,
          slug: info.slug,
          file: face.file,
          face,
          range: face.r === undefined ? undefined : list.ranges[face.r],
          bytes,
        })
    })
    const license = await fetchBytes(fontFileUrl(info.slug, info.licenseFile))
    if (license && picked.length)
      licenses.push({ slug: info.slug, file: info.licenseFile, bytes: license })
  }
  return { fonts, licenses }
}

/** @font-face rules for embedded fonts; `src` maps each font to its URL in the export. */
export function embeddedFontCss(
  fonts: EmbeddedFont[],
  src: (font: EmbeddedFont) => string,
): string {
  return fonts
    .map((f) => {
      const face = { ...f.face, r: f.range === undefined ? undefined : 0 }
      return fontFaceRule(f.family, face, f.range === undefined ? [] : [f.range], src(f))
    })
    .join('\n')
}

/** base64 data URL of a font file (stand-alone SVG export) */
export function fontDataUrl(bytes: Uint8Array): string {
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return `data:font/woff2;base64,${btoa(binary)}`
}
