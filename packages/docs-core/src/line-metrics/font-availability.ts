// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { KO_FONT_RE } from './font-metrics'

/**
 * Font family → canvas CSS font-family fallback chain.
 * When a common Word font is missing locally, fall back to metric-compatible
 * open-source fonts (registered in fonts/fonts.css); identical widths keep line
 * breaks aligned with Word and the offline pagination model. CJK families fall
 * back to macOS equivalents (CJK width is always 1em, so this is mostly glyph appearance).
 */
/**
 * Whether a font family actually resolves on this machine. document.fonts.check
 * is useless in Chromium (true for any unknown system-ish family), so this
 * measures a mixed-script sample against both generic fallbacks: a family that
 * changes neither width doesn't exist.
 */
/**
 * Bundled web fonts (fonts.css). The canvas probe resolves them, but they are
 * last-resort subset faces, so substitution decisions treat them as missing.
 */
export const BUNDLED_FONTS = new Set([
  'Noto Sans CJK SC',
  'Noto Serif CJK SC',
  'GladOffice Sans KR',
  'GladOffice Serif KR',
  'GladOffice Gothic KR',
  'GladOffice Poppins',
  'GladOffice Tamil',
  'GladOffice Fullwidth TC',
  'GladOffice Songti SC',
  'GladOffice Songti TC',
  'Carlito GO',
  'Aptos GO',
  'Aptos Display GO',
  'Century Gothic GO',
  'Caladea',
  'Liberation Serif',
  'Liberation Sans',
  'Liberation Mono',
])
const BUNDLED_LC = new Set([...BUNDLED_FONTS].map((f) => f.toLowerCase()))
export function isBundledFont(name: string): boolean {
  return BUNDLED_LC.has(name.toLowerCase())
}

const fontAvailableCache = new Map<string, boolean>()
export function isFontAvailable(font: string): boolean {
  if (typeof document === 'undefined') return false
  const cached = fontAvailableCache.get(font)
  if (cached !== undefined) return cached
  let available = false
  try {
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (ctx) {
      const sample = '한글あア中文abcWXYmm123'
      const quoted = `"${font.replace(/"/g, '')}"`
      const widthWith = (family: string) => {
        ctx.font = `32px ${family}`
        return ctx.measureText(sample).width
      }
      available =
        widthWith(`${quoted}, monospace`) !== widthWith('monospace') ||
        widthWith(`${quoted}, serif`) !== widthWith('serif')
    }
  } catch {
    /* headless/test environments treat every font as missing */
  }
  fontAvailableCache.set(font, available)
  return available
}

/**
 * Ascent/descent of a family chain's primary face, as percentages of the em
 * (canvas fontBoundingBox at 1000px for 0.1% granularity). Fuels the typed-grid
 * strut alias in doc-style-css; null where canvas metrics are unavailable (jsdom).
 */
const chainMetricsCache = new Map<string, { ascentPct: number; descentPct: number } | null>()

/** embedded faces registered/revoked: their availability and every chain's metrics may have flipped */
export function noteEmbeddedFontsChanged(families: readonly string[]): void {
  for (const f of families) fontAvailableCache.delete(f)
  chainMetricsCache.clear()
}
export function fontChainMetricsPct(
  chain: string,
): { ascentPct: number; descentPct: number } | null {
  const cached = chainMetricsCache.get(chain)
  if (cached !== undefined) return cached
  let out: { ascentPct: number; descentPct: number } | null = null
  try {
    const ctx = document.createElement('canvas').getContext('2d')
    if (ctx) {
      ctx.font = `1000px ${chain}`
      const m = ctx.measureText('M')
      if (typeof m.fontBoundingBoxAscent === 'number' && m.fontBoundingBoxAscent > 0) {
        out = { ascentPct: m.fontBoundingBoxAscent / 10, descentPct: m.fontBoundingBoxDescent / 10 }
      }
    }
  } catch {
    out = null
  }
  // a web face of the chain still loading measures as the face behind it
  // (font-display:block subsets): measure again once it has loaded
  if (!chainFontsLoaded(chain)) return out
  chainMetricsCache.set(chain, out)
  return out
}

/** no regular full-range web face of the chain's families is still unloaded (true outside a
 *  document). FontFaceSet.check() cannot tell: Chromium answers true while such a
 *  subset loads when the chain also names a system family. */
export function chainFontsLoaded(chain: string): boolean {
  if (typeof document === 'undefined' || !document.fonts) return true
  const names = new Set(
    chain.split(',').map((f) =>
      f
        .trim()
        .replace(/^['"]|['"]$/g, '')
        .toLowerCase(),
    ),
  )
  try {
    for (const face of document.fonts) {
      // a unicode-range cut (superscripts...) does not lead the chain's line box
      if (face.status === 'loaded' || face.style !== 'normal') continue
      if (face.unicodeRange && !/^U\+0+-10FFFF$/i.test(face.unicodeRange.trim())) continue
      if (!/^(normal|400)$/.test(face.weight)) continue
      if (names.has(face.family.replace(/^['"]|['"]$/g, '').toLowerCase())) return false
    }
  } catch {
    /* no iterable FontFaceSet (jsdom) */
  }
  return true
}

// ─── Document fontTable (word/fontTable.xml substitution hints) ─────────────

/** current document's fontTable, keyed by NFKC-lowercased name */
let docFontTable = new Map<string, { altName?: string; panose?: string }>()

export function setDocFontTable(
  entries: ReadonlyArray<{ name: string; altName?: string; panose?: string }> | null | undefined,
): void {
  docFontTable = new Map()
  for (const e of entries ?? []) {
    docFontTable.set(e.name.normalize('NFKC').toLowerCase(), {
      ...(e.altName ? { altName: e.altName } : {}),
      ...(e.panose ? { panose: e.panose } : {}),
    })
  }
}

/** fontTable altName of a locally missing font (Word substitutes it wholesale) */
export function fontTableAltName(font: string): string | undefined {
  const key = font.normalize('NFKC').toLowerCase()
  const alt = docFontTable.get(key)?.altName
  if (!alt || alt.normalize('NFKC').toLowerCase() === key) return undefined
  if (!isBundledFont(font) && isFontAvailable(font)) return undefined
  return alt
}

/**
 * Hangul-lettered family name whose fontTable altName is Batang: Word for Mac
 * lays it out in Batang even when the named face is installed (corpus
 * 2026-09-24, a Nanum Myeongjo declared by its Korean name with altName Batang
 * pitched 1.3029 with Batang advances), so the installed head must not lead.
 */
export function krBatangAltNamed(font: string): boolean {
  const head = font.split(',')[0].replace(/['"]/g, '').normalize('NFKC').trim()
  if (!/[\uac00-\ud7a3]/.test(head)) return false
  const alt = docFontTable.get(head.toLowerCase())?.altName?.normalize('NFKC').toLowerCase()
  return !!alt && /batang|\ubc14\ud0d5/.test(alt)
}

/** PANOSE serif-style byte (2nd): 0B-0F sans, 02-0A serif, 00/01/none unknown */
export function panoseSerifHint(font: string): 'serif' | 'sans' | undefined {
  const panose = docFontTable.get(font.normalize('NFKC').toLowerCase())?.panose
  const hex = panose?.replace(/[^0-9a-f]/gi, '')
  if (!hex || hex.length < 4 || /^0+$/.test(hex)) return undefined
  const serifStyle = parseInt(hex.slice(2, 4), 16)
  if (serifStyle >= 0x0b && serifStyle <= 0x0f) return 'sans'
  if (serifStyle >= 0x02 && serifStyle <= 0x0a) return 'serif'
  return undefined
}

/**
 * Line factor for hangul-lettered vendor names outside the known Korean set:
 * a missing face whose fontTable PANOSE says sans substitutes into the Malgun
 * class (Word probe 2026-08-22: 1.7371, not Batang's 1.3029); everything else
 * stays Batang-ward. Null for non-hangul or known Korean names.
 */
export function krNameLineFactor(font: string): number | null {
  const nfkc = font.normalize('NFKC')
  if (!/[가-힣ᄀ-ᇿ㄰-㆏]/.test(nfkc)) return null
  if (KO_FONT_RE.test(nfkc)) return null
  const missing = isBundledFont(font) || !isFontAvailable(font)
  return missing && panoseSerifHint(font) === 'sans' ? 1.7371 : 1.3029
}

/**
 * Missing Noto/Source Han KR variant whose fontTable PANOSE says sans: Word
 * substitutes Malgun Gothic wholesale (probe 2026-09-11: Noto Sans KR with
 * PANOSE 020B.. lays hangul and Latin in MalgunGothic at 1.7371), while the
 * same name without a fontTable hint stays Batang-ward (probe 2026-08-13).
 */
export function krSansVariantSubstituted(font: string): boolean {
  const head = font.split(',')[0].replace(/['"]/g, '').normalize('NFKC').trim()
  if (!/^(?:noto|source han) (?:sans|serif)(?: cjk)? ?(?:kr|k)\b/i.test(head)) return false
  return (isBundledFont(head) || !isFontAvailable(head)) && panoseSerifHint(head) === 'sans'
}

/** missing BIZ UD face: Word substitutes Yu Gothic (sans, 1.44) whatever the name says */
export function bizUdSubstituted(font: string): boolean {
  const head = font.split(',')[0].replace(/['"]/g, '').trim()
  if (!/biz ud/i.test(head)) return false
  return isBundledFont(head) || !isFontAvailable(head)
}

/**
 * Ricoh HG faces of the Windows JP Office bundle that Word for Mac does not
 * ship (its DFonts carry only Gothic E, Mincho E, Soei Kaku Gothic UB and Maru
 * Gothic M-PRO, rendered real at the MS-class pitch): Word substitutes Yu
 * Gothic wholesale, kana, kanji and Latin alike, whatever the name says (probe
 * 2026-09-16: 14.4pt @10pt = 1.44 for HG(P/S) Kyokashotai, HG Mincho B, HG
 * Gyoshotai, HG Sei-Kaishotai-PRO, HG Soei Kaku Pop-tai, HGS Soei Presence EB,
 * HG Gothic M; the JP-named Hiragino Kaku Gothic Pro W3 the same).
 */
const HG_SUBSTITUTED_RE = new RegExp(
  `^hg[ps]?(\u6559\u79d1\u66f8\u4f53|\u660e\u671db|\u884c\u66f8\u4f53|\u6b63\u6977\u66f8\u4f53|\u5275\u82f1\u89d2\u30dd\u30c3\u30d7\u4f53|\u5275\u82f1\u30d7\u30ec\u30bc\u30f3\u30b9|\u30b4\u30b7\u30c3\u30afm)|^\u30d2\u30e9\u30ae\u30ce\u89d2\u30b4`,
)

export function hgSubstituted(font: string): boolean {
  const head = font.split(',')[0].replace(/['"]/g, '').trim()
  if (!HG_SUBSTITUTED_RE.test(head.normalize('NFKC').toLowerCase())) return false
  return isBundledFont(head) || !isFontAvailable(head)
}
