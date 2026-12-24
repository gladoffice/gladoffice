// SPDX-License-Identifier: Apache-2.0
import { tableTexts } from '../utils/table'
import type { CanvasElement, Page } from '../types'
import {
  HOSTED,
  facesForWeight,
  familyFaces,
  hostedSliceSubset,
  inRange,
  sfntBytes,
  type HostedFace,
} from '@gladoffice/fonts'
import type { FontEmbedScope } from '@gladoffice/platform/font-embed'
import { fallbackRuns } from '@gladoffice/fonts/fallback'
import { resolveStyle } from '../text/runs'
import { paragraphMarkers } from '../text/list'
import { cleanVariation, variationSettings } from '../text/axes'
import { toBase64 } from '@gladoffice/platform/base64'
import { isDeckFont } from './deck-fonts'
import { isGenericFamily } from './loader'

/**
 * The fonts an HTML or SVG export carries (docs/spec/fonts.md, Exports): the GladOffice
 * fonts' files and granted device fonts whose license allows embedding, as much of each
 * as the scope says (docs/spec/font-embedding.md, 7). The families it cannot carry are
 * named in the export notice.
 */

export type FontMime = 'font/woff2' | 'font/ttf' | 'font/otf'

/** A font file an export carries, with what its @font-face rule declares. */
export interface EmbeddedFont {
  family: string
  /** where the file goes under `fonts/` in an HTML export */
  path: string
  /** the weights the file draws */
  weight: [number, number]
  /** an italic face */
  italic?: boolean
  /** the width range the file draws, percent (a width axis) */
  stretch?: [number, number]
  /** the face's unicode-range (absent for a whole face) */
  range?: string
  mime: FontMime
  bytes: Uint8Array
}

/** A license file to ship next to the fonts of a family. */
export interface EmbeddedLicense {
  /** where the file goes under `fonts/` */
  path: string
  bytes: Uint8Array
}

export interface ExportFonts {
  fonts: EmbeddedFont[]
  licenses: EmbeddedLicense[]
  /** the families the export uses but does not carry, for its notice */
  missing: string[]
}

/** The system emoji font draws emoji on purpose; it is never named as missing. */
const SYSTEM_FONTS = new Set(['noto color emoji'])

/** Whether a family is one the export should carry (not a generic or the system emoji font). */
const namedFamily = (family: string): boolean =>
  !!family && !isGenericFamily(family) && !SYSTEM_FONTS.has(family.toLowerCase())

/** One instance of a family the text draws: weight, style, width and other axes. */
export interface FaceInstance {
  weight: number
  italic: boolean
  /** percent; 100 is the normal width */
  stretch: number
  variation?: Record<string, number>
}

/** The same key for the same instance, from the model or from computed CSS. */
export const instanceKey = (i: FaceInstance): string =>
  `${i.weight}|${i.italic ? 'i' : ''}|${i.stretch}|${i.variation ? variationSettings(i.variation) : ''}`

/** The text a family draws, and how. */
interface FamilyUsage {
  weights: Set<number>
  /** the weights drawn in italic */
  italics: Set<number>
  chars: Set<number>
  /** every instance drawn, by `instanceKey` (PDF subsets are pinned to each) */
  instances: Map<string, FaceInstance>
}

/**
 * Text and weights per family on the given pages (each run counts in its own font, each
 * character in the script fallback that draws it, docs/spec/fonts.md). A text box that
 * changes case counts both cases, as the page may draw either.
 */
export function usage(pages: Page[]): Map<string, FamilyUsage> {
  const out = new Map<string, FamilyUsage>()
  const add = (family: string, look: number | FaceInstance, text: string, cased = false) => {
    if (!namedFamily(family)) return
    const instance = typeof look === 'number' ? { weight: look, italic: false, stretch: 100 } : look
    const entry = (f: string) => {
      let u = out.get(f)
      if (!u)
        out.set(
          f,
          (u = { weights: new Set(), italics: new Set(), chars: new Set(), instances: new Map() }),
        )
      u.weights.add(instance.weight)
      if (instance.italic) u.italics.add(instance.weight)
      u.instances.set(instanceKey(instance), instance)
      return u
    }
    entry(family)
    const all = cased ? `${text}${text.toUpperCase()}${text.toLowerCase()}` : text
    for (const piece of fallbackRuns(family, all)) {
      const u = entry(piece.family)
      for (const ch of piece.text) u.chars.add(ch.codePointAt(0)!)
    }
  }
  const visit = (els: CanvasElement[]) => {
    for (const el of els) {
      if (el.type === 'text') {
        const cased = (t?: string) => !!t && t !== 'none'
        const variation = cleanVariation(el.fontVariation)
        const look = (s: { fontWeight: number; italic: boolean; fontStretch?: number }) => ({
          weight: s.fontWeight,
          italic: !!s.italic,
          stretch: s.fontStretch ?? 100,
          ...(variation ? { variation } : {}),
        })
        // plain text and list markers render in the base font
        if (!el.paragraphs) add(el.fontFamily, look(el), el.text, cased(el.textTransform))
        else if (el.listStyle && el.listStyle !== 'none')
          add(el.fontFamily, look(el), '•0123456789.')
        // an imported marker draws in its own font, a numbered one with its live number
        const own = el.paragraphs ? paragraphMarkers(el.paragraphs) : []
        for (const run of el.paragraphs?.flatMap((p, i) =>
          p.marker ? [{ ...p.marker, text: own[i] ?? '' }, ...p.runs] : p.runs,
        ) ?? []) {
          const s = resolveStyle(el, run)
          add(s.fontFamily, look(s), run.text, cased(s.textTransform))
        }
      }
      if (el.type === 'group') visit(el.children)
      if (el.type === 'form')
        add(
          el.fontFamily,
          el.fontWeight,
          [el.label, el.value, el.placeholder, ...el.options].join(' '),
        )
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
  const has = inRange(range)
  for (const cp of chars) if (has(cp)) return true
  return false
}

/** The format a font file declares in its @font-face rule. */
const FORMAT: Record<FontMime, string> = {
  'font/woff2': 'woff2',
  'font/ttf': 'truetype',
  'font/otf': 'opentype',
}

/** A TrueType or OpenType (CFF) file, by its first four bytes. */
const sfntMime = (bytes: Uint8Array): FontMime =>
  String.fromCharCode(...bytes.subarray(0, 4)) === 'OTTO' ? 'font/otf' : 'font/ttf'

async function fetchBytes(url: string | undefined): Promise<Uint8Array | null> {
  if (!url) return null
  try {
    const res = await fetch(url)
    return res.ok ? new Uint8Array(await res.arrayBuffer()) : null
  } catch {
    return null
  }
}

/** Each code point of `chars` that a unicode-range covers, as a string. */
function covered(range: string | undefined, chars: Set<number>): string {
  const has = range === undefined ? () => true : inRange(range)
  let out = ''
  for (const cp of chars) if (has(cp)) out += String.fromCodePoint(cp)
  return out
}

/**
 * A GladOffice family: of the faces of the weights used, every slice (Whole font), the
 * WOFF2 files whose unicode-range covers the text (Used slices), or those cut to the
 * characters each draws (Used characters, TrueType with the slice's range).
 */
async function gladofficeFiles(
  family: string,
  u: FamilyUsage,
  out: ExportFonts,
  scope: FontEmbedScope,
): Promise<boolean> {
  const { fontFileUrl } = await import('@gladoffice/fonts/urls')
  const info = HOSTED[family]
  const list = await familyFaces(family)
  if (!list) return false
  const wanted = new Set<HostedFace>()
  for (const w of u.weights) for (const f of facesForWeight(list.faces, w)) wanted.add(f)
  for (const w of u.italics) for (const f of facesForWeight(list.faces, w, true)) wanted.add(f)
  const picked = [...wanted].filter(
    (f) => scope === 'font' || f.r === undefined || rangeCovers(list.ranges[f.r], u.chars),
  )
  const rangeOf = (face: HostedFace) => (face.r === undefined ? undefined : list.ranges[face.r])
  const cut = scope === 'characters'
  const got = await Promise.all(
    picked.map((f) =>
      cut
        ? hostedSliceSubset(family, f, covered(rangeOf(f), u.chars)).catch(() => null)
        : fetchBytes(fontFileUrl(info.slug, f.file)),
    ),
  )
  picked.forEach((face, i) => {
    const bytes = got[i]
    if (bytes)
      out.fonts.push({
        family,
        path: `${info.slug}/${cut ? face.file.replace(/\.woff2$/, '.ttf') : face.file}`,
        weight: face.weight,
        ...(face.italic ? { italic: true } : {}),
        ...(face.stretch ? { stretch: face.stretch } : {}),
        range: rangeOf(face),
        mime: cut ? 'font/ttf' : 'font/woff2',
        bytes,
      })
  })
  const license = await fetchBytes(fontFileUrl(info.slug, info.licenseFile))
  if (license && picked.length)
    out.licenses.push({ path: `${info.slug}/${info.licenseFile}`, bytes: license })
  return got.every(Boolean)
}

/**
 * A device font: per weight, the installed face, whole or (Used characters) cut to the
 * text (`sfntBytes`: only with access already granted, never past a license that forbids
 * embedding).
 */
async function deviceFiles(
  family: string,
  u: FamilyUsage,
  out: ExportFonts,
  scope: FontEmbedScope,
): Promise<boolean> {
  const text = String.fromCodePoint(...u.chars)
  // an ASCII file name; a name in another script by its code points
  const ascii = family
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
  const slug = ascii || [...family].map((c) => c.codePointAt(0)!.toString(16)).join('-')
  const files: EmbeddedFont[] = []
  for (const weight of [...u.weights].sort((a, b) => a - b)) {
    const result = await sfntBytes(family, weight, text, {}, { whole: scope !== 'characters' })
    if (!result.ok) return false
    for (const [i, face] of result.faces.entries()) {
      const mime = sfntMime(face.bytes)
      const ext = mime === 'font/otf' ? 'otf' : 'ttf'
      files.push({
        family,
        path: `device/${slug}-${weight}${i ? `-${i + 1}` : ''}.${ext}`,
        weight: [weight, weight],
        mime,
        bytes: face.bytes,
      })
    }
  }
  out.fonts.push(...files)
  return true
}

/**
 * The font files a set of pages needs: the GladOffice fonts' files (from our own origin)
 * and granted device fonts, as much of each as `scope` says (default Used slices). A
 * family it cannot carry (no access, a license that forbids embedding, a deck's own font,
 * a file that cannot be read) is listed in `missing`; the export still works and keeps
 * the name.
 */
export async function collectFonts(
  pages: Page[],
  scope: FontEmbedScope = 'slices',
): Promise<ExportFonts> {
  const out: ExportFonts = { fonts: [], licenses: [], missing: [] }
  for (const [family, u] of usage(pages)) {
    const carried = HOSTED[family]
      ? await gladofficeFiles(family, u, out, scope)
      : !isDeckFont(family) && (await deviceFiles(family, u, out, scope))
    if (!carried) out.missing.push(family)
  }
  out.missing.sort((a, b) => a.localeCompare(b, 'en'))
  return out
}

/** @font-face rules for embedded fonts; `src` maps each font to its URL in the export. */
export function embeddedFontCss(
  fonts: EmbeddedFont[],
  src: (font: EmbeddedFont) => string,
): string {
  return fonts
    .map((f) => {
      const [lo, hi] = f.weight
      const range = f.range === undefined ? '' : `unicode-range:${f.range};`
      const stretch = f.stretch ? `font-stretch:${f.stretch[0]}% ${f.stretch[1]}%;` : ''
      return `@font-face{font-family:${JSON.stringify(f.family)};font-style:${f.italic ? 'italic' : 'normal'};font-weight:${lo === hi ? lo : `${lo} ${hi}`};${stretch}font-display:swap;src:url(${JSON.stringify(src(f))}) format("${FORMAT[f.mime]}");${range}}`
    })
    .join('\n')
}

/** A font file as a data URL with its own MIME type (stand-alone SVG export). */
export function fontDataUrl(font: EmbeddedFont): string {
  return `data:${font.mime};base64,${toBase64(font.bytes)}`
}
