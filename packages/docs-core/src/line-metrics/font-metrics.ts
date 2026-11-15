// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { DocGrid } from '@gladoffice/docx-engine'
import {
  krBatangAltNamed,
  krNameLineFactor,
  krSansVariantSubstituted,
  bizUdSubstituted,
  hgSubstituted,
} from './font-availability'
import { cssFontFamily } from './css-font-family'
import { isHangul } from './autospace'

// ─── Font metrics interface (same interface as pptx-render/metrics.ts) ─────

export interface RunStyle {
  fontFamily: string
  fontSizePx: number
  bold: boolean
  italic: boolean
}

export interface FontMetrics {
  ascent: number
  descent: number
  lineHeight: number
}

export interface FontMetricsProvider {
  metrics(style: RunStyle): FontMetrics
  measure(text: string, style: RunStyle): number
}

// ─── Heuristic metrics (deterministic, unit-testable) ──────────────────────

/**
 * Estimate advance by character class (as a fraction of the font size).
 * Ported directly from pptx-render/metrics.ts HeuristicMetrics.
 */
export const MONO_FONT_RE =
  /consolas|courier|menlo|monaco|cascadia|sf mono|jetbrains mono|source code|fira code|(liberation|roboto|ubuntu|dejavu sans|andale) mono|lucida console/i

/** Constant Latin advance for monospace families (chain-head name decides); null when proportional */
export function monospaceAdvanceEm(fontFamily: string): number | null {
  const head = fontFamily.split(',')[0]
  if (/^'?(ms (gothic|mincho)|ＭＳ (ゴシック|\u660e\u671d))'?$/i.test(head.trim())) return 0.5
  if (!MONO_FONT_RE.test(head)) return null
  return /consolas/i.test(head) ? 0.55 : 0.6
}

function charAdvanceEm(code: number): number {
  if (
    isHangul(code) ||
    (code >= 0x3000 && code <= 0x30ff) ||
    (code >= 0x3400 && code <= 0x9fff) ||
    (code >= 0xf900 && code <= 0xfaff) ||
    (code >= 0xff00 && code <= 0xff60) ||
    (code >= 0xffe0 && code <= 0xffe6)
  ) {
    return 1.0
  }
  if (code >= 0x1f000 || (code >= 0x2600 && code <= 0x27bf)) return 1.0
  // Arabic joins cursively: isolated-form widths overshoot, so keep the estimate low
  if (
    (code >= 0x0600 && code <= 0x06ff) ||
    (code >= 0x0750 && code <= 0x077f) ||
    (code >= 0x08a0 && code <= 0x08ff)
  ) {
    return 0.35
  }
  if ("iIlj.,:;'!|".includes(String.fromCharCode(code))) return 0.28
  if (' ftr'.includes(String.fromCharCode(code))) return 0.32
  if ('mwMW'.includes(String.fromCharCode(code))) return 0.82
  return 0.52
}

export class HeuristicMetrics implements FontMetricsProvider {
  metrics(style: RunStyle): FontMetrics {
    const s = style.fontSizePx
    // Windows metric line heights ((usWinAscent+usWinDescent) / UPM) differ a lot by font:
    //   PMingLiU / MingLiU (Traditional Chinese): ~1.0em (compact)
    //   SimSun / NSimSun / SimHei families (Simplified Chinese): ~1.3em (expanded)
    //   Calibri / Arial / Times (Western): ~1.2em (standard)
    // ascent/descent keep the generic ratios (0.8/0.2 em); lineHeight uses the per-font factor
    return {
      ascent: s * 0.8,
      descent: s * 0.2,
      lineHeight: s * lineHeightFactor(style.fontFamily),
    }
  }

  measure(text: string, style: RunStyle): number {
    const monoEm = monospaceAdvanceEm(style.fontFamily)
    let em = 0
    for (const ch of text) {
      const cp = ch.codePointAt(0) ?? 0
      const base = charAdvanceEm(cp)
      // fullwidth (CJK/emoji) chars stay 1.0em even in monospace fonts
      em += monoEm !== null && base < 1 ? monoEm : base
    }
    const boldFactor = style.bold && monoEm === null ? 1.04 : 1
    return em * style.fontSizePx * boldFactor
  }
}

/**
 * Real advances from an offscreen canvas in the renderer's family chain; the
 * per-class heuristic runs ~15% wide on Times-like faces and over-grows autofit columns.
 */
export class CanvasMetrics implements FontMetricsProvider {
  private cache = new Map<string, number>()
  constructor(
    private ctx: CanvasRenderingContext2D,
    private fallback: FontMetricsProvider = new HeuristicMetrics(),
  ) {
    // document text renders unkerned by default (Word semantics, styles.css)
    if ('fontKerning' in ctx) ctx.fontKerning = 'none'
    // advances measured before a @font-face resolved are the fallback face's
    if (typeof document !== 'undefined' && document.fonts?.addEventListener) {
      document.fonts.addEventListener('loadingdone', () => this.cache.clear())
    }
  }

  metrics(style: RunStyle): FontMetrics {
    return this.fallback.metrics(style)
  }

  measure(text: string, style: RunStyle): number {
    const font = `${style.italic ? 'italic ' : ''}${style.bold ? 'bold ' : ''}${style.fontSizePx}px ${cssFontFamily(style.fontFamily)}`
    const key = `${font}|${text}`
    let w = this.cache.get(key)
    if (w === undefined) {
      this.ctx.font = font
      w = this.ctx.measureText(text).width
      if (this.cache.size > 20000) this.cache.clear()
      this.cache.set(key, w)
    }
    return w
  }
}

function canvasContext(): CanvasRenderingContext2D | null {
  try {
    return typeof document === 'undefined'
      ? null
      : document.createElement('canvas').getContext('2d')
  } catch {
    return null
  }
}

let canvasMetricsSingleton: FontMetricsProvider | null | undefined
/** CanvasMetrics when a 2D context exists (renderer), else null (jsdom/tests) */
export function canvasMetrics(): FontMetricsProvider | null {
  if (canvasMetricsSingleton !== undefined) return canvasMetricsSingleton
  const ctx = canvasContext()
  canvasMetricsSingleton =
    ctx && typeof ctx.measureText === 'function' ? new CanvasMetrics(ctx) : null
  return canvasMetricsSingleton
}

/** Korean font names (Windows/Noto/Source Han/Nanum faces + bundled subsets) */
export const KO_FONT_RE =
  /malgun|맑은|batang|바탕|myeongjo|myungjo|명조|gungsuh|궁서|gulim|굴림|dotum|돋움|nanum|나눔|gladoffice (sans|serif) kr|(noto|source han) (sans|serif)[^,]*\bk(r|orean)?\b/i

/**
 * Per-font single-spacing line-height factor. Re-baselined against Word for
 * Mac (batch probe 2026-08-13: docx per family/size converted by installed
 * Word, baseline pitch measured from the PDF). Latin faces matched the old
 * LO-era values exactly; the CJK entries moved a lot because Word renders
 * with its own bundled faces (SimSun/Batang/PMingLiU at 1.3029, Malgun
 * 1.7371, Meiryo 1.9429, YaHei 1.7143, Yu 1.44) instead of the macOS
 * substitutes LO measured. Unprobed names keep their LO values until probed.
 */
/** Word's own symbol faces (Office DFonts symbol.ttf 5.00i, Wingdings 5.03,
 *  Webdings 5.00), hhea = win totals over 2048: Symbol 2059+450, Wingdings
 *  1841+432, Wingdings 2 1727+432, Wingdings 3 1900+432, Webdings 1638+410.
 *  Word row pitch 16.33px @10pt on a regression sample = the
 *  Symbol run (the macOS Symbol.ttf, 1436+612, is not what Word lays out with) */
const SYMBOL_FACE_FACTORS: Record<string, number> = {
  symbol: 1.2251,
  wingdings: 1.1099,
  'wingdings 2': 1.0542,
  'wingdings 3': 1.1387,
  webdings: 1.0,
}

/** Segoe UI text family (not the Emoji/Symbol/Historic/Print/Script cuts) */
export const SEGOE_UI_TEXT_RE = /^segoe ui( (light|semilight|semibold|black|variable))?$/

/** line boxes of the open document's embedded faces, keyed like docFontTable */
let embeddedLineBoxes = new Map<string, { factor: number; descent: number }>()

/** first entry per family wins: callers list the regular cut first */
export function setEmbeddedLineMetrics(
  faces: ReadonlyArray<{ family: string; ascent: number; descent: number; lineGap: number }>,
): void {
  embeddedLineBoxes = new Map()
  for (const f of faces) {
    const key = f.family.normalize('NFKC').toLowerCase().trim()
    const factor = f.ascent + f.descent + f.lineGap
    if (embeddedLineBoxes.has(key) || !(factor > 0.5 && factor < 4)) continue
    embeddedLineBoxes.set(key, { factor: Math.round(factor * 1e4) / 1e4, descent: f.descent })
  }
}

/**
 * Single-spacing factor of a line Word sets in SimSun (docs/spec/docs-layout-fields.md,
 * East Asian line boxes). Word 2024 on Windows pitches 12 pt SimSun at 1.15 lines
 * 17.898 pt (pagination corpus 09, 38 pitches per full page), and Word for Mac breaks
 * those pages on the same lines. The older 1.3029 was one pitch read off a PDF whose
 * coordinates are quantized to 1/600 in (13.68 pt = 114 units at 10.5 pt); the true
 * 13.62 pt alternates 113 and 114 units. Also used where Word substitutes SimSun.
 */
export const SIMSUN_LINE_FACTOR = 1.2969

export function lineHeightFactor(fontFamily: string): number {
  const f = fontFamily.toLowerCase()
  // an embedded face renders real: Word lays it with its own hhea total
  // (probe 2026-09-23, typo/win groups and USE_TYPO_METRICS ignored)
  const embedded = embeddedLineBoxes.get(f.normalize('NFKC').trim())
  if (embedded) return embedded.factor
  const symbolFace = SYMBOL_FACE_FACTORS[f.trim()]
  if (symbolFace !== undefined) return symbolFace
  // Aptos (M365 cloud face): Word probe 2026-08-22 measured 1.22, same as Calibri
  if (f.includes('aptos')) return 1.22
  // PMingLiU/MingLiU (Word probe: Office ships the real face at 1.3029)
  if (f.includes('pmingliu') || f.includes('mingliu') || f.includes('細明體')) {
    return 1.3029
  }
  // NanumGothic: mac Word lays out with the OS downloadable asset — factor =
  // its hhea total (1.15em) × Word's 1.3 EA multiplier (the same rule
  // reproduces Batang 1.3029, Malgun 1.7371, Meiryo 1.9429, Yu 1.44);
  // ink-band measured 20.24pt at 10pt/1.35x on regression sample run7/19
  if (krBatangAltNamed(fontFamily)) return 1.3029
  if (/nanum ?gothic|나눔 ?고딕/.test(f)) return 1.495
  // NanumMyeongjo: the OS downloadable asset renders real (Word probe
  // 2026-08-24: 18pt @12pt and 53.9pt @36pt = 1.5, its hhea 1.154 x 1.3);
  // NanumBarunGothic instead substitutes to Batang (probe 1.3042) and keeps
  // the KO_FONT_RE value below
  if (/nanum ?myeongjo|나눔 ?명조/.test(f)) return 1.5
  // Korean faces (Word probe 2026-08-13: Malgun 1.7371, Batang class 1.3029)
  if (KO_FONT_RE.test(f)) {
    return /malgun|맑은/.test(f) || krSansVariantSubstituted(fontFamily) ? 1.7371 : 1.3029
  }
  // Japanese faces: MS (P)Mincho/Gothic substitute into the Hiragino class
  // (1.7); Meiryo 1.775. Yu Mincho/Gothic: Word probe 2026-08-13 measured
  // exactly 1.44 at 10.5/12pt with Office's own yumin.ttf (the old 2.2667 was
  // an LO-baseline value and doubled every empty line under an 18pt docGrid)
  if (/游|yu (gothic|mincho)|yugoth|yumin/.test(f)) return 1.44
  // Meiryo UI is the compact UI cut, far below Meiryo (Word probe 2026-08-22)
  if (/(meiryo|メイリオ) ?ui/.test(f)) return 1.65
  if (/meiryo|メイリオ/.test(f)) return 1.9429
  // BIZ UD: Word for Mac lacks the UDP cuts and substitutes Yu Gothic wholesale
  // (probe 2026-09-03: 1.44 at 10.5/11/12pt); an installed face renders real
  if (f.includes('biz ud')) return bizUdSubstituted(fontFamily) ? 1.44 : 1.3029
  if (hgSubstituted(fontFamily)) return 1.44
  if (/mincho|明朝|ゴシック|ms (ui )?p?gothic|hiragino|osaka|kozuka|小塚/.test(f.normalize('NFKC')))
    return 1.3029
  // missing Noto/Source Han SC: Word substitutes SimSun (probe
  // 2026-08-13; bare 'Noto Sans SC' presumed same substitution)
  if (/^noto sans sc$/.test(f)) return SIMSUN_LINE_FACTOR
  if (/^(noto|source han) (sans|serif)( cjk)? ?(sc|cn|tc|tw|hk)\b/.test(f))
    return SIMSUN_LINE_FACTOR
  // Songti class (installed Songti SC / STSong)
  if (f.includes('simsun') || f.includes('nsimsun') || f.includes('宋体')) return SIMSUN_LINE_FACTOR
  // FangSong renders in the SimSun class, not PingFang (Word probe 2026-08-22)
  if (f.includes('仿宋') || f.includes('fangsong') || f.includes('simfang')) return 1.3029
  if (/(^|\s)(songti|stsong)\b/.test(f)) return 1.7
  // STZhongsong ships with Office and renders real (probe 2026-08-23: hhea x 1.3)
  if (/zhongsong|中宋/.test(f)) return 1.725
  // STXihei (HuaWen XiHei) is a macOS system face Word renders real (probe
  // 2026-08-23: 21.5pt @12pt, 64.5pt @36pt); other vendors' thin-hei cuts
  // are missing faces that substitute into the SimSun class instead
  if (/stxihei|华文细黑/.test(f)) return 1.79
  // FZ XiaoBiaoSong and KaiTi GB2312/GBK: Word for Mac lacks them and substitutes
  // Microsoft YaHei wholesale (probe 2026-08-23, gov-doc sample confirmed)
  if (/xiaobiaosong|小标宋/.test(f)) return 1.7143
  if ((f.includes('楷体') || f.includes('kaiti')) && /gb2312|gbk/.test(f)) return 1.7143
  // SimHei ships with Office; Word renders it at the SimSun-class pitch
  // (probe 2026-08-23: 15.6pt @12pt — the old 1.0 was a macOS-Heiti LO value)
  if (f.includes('黑体') || f.includes('simhei')) return 1.3029
  // KaiTi ships with Office for Mac and renders real at the SimSun-class pitch
  // (probe 2026-08-23: 15.6pt @12pt and 46.7pt @36pt, Latin runs the same —
  // the old 1.0 was a macOS-Kaiti LO value)
  if ((f.includes('楷体') || f.includes('kaiti')) && !/gb2312|_gbk|gbk/.test(f)) return 1.3029
  if (f.includes('microsoft yahei') || f.includes('microsoftyahei') || f.includes('雅黑'))
    return 1.7143
  // DengXian ships with Office for Mac and renders real (text probe
  // 2026-08-13 and empty-line probe 2026-08-25 both 16.32pt @12pt = 1.36;
  // under a 15.6pt grid 10.5pt fits one cell and 12pt takes two, matching
  // Word — the old 1.775 PingFang-class value doubled the 10.5pt rows)
  if (f.includes('dengxian') || f.includes('等线')) return 1.36
  // missing GB faces and other zh names substitute into the PingFang class
  if (
    f.includes('楷体') ||
    f.includes('kaiti') ||
    f.includes('宋') || // Song-family display faces and related variants
    f.includes('microsoft yahei') ||
    f.includes('microsoftyahei') ||
    f.includes('雅黑') ||
    f.includes('simkai')
  ) {
    return 1.775
  }
  // DFKai-SB is missing on Word for Mac, which lays it out as Microsoft YaHei
  // (probe 2026-09-23: 20.6pt @12pt)
  if (/\u6a19\u6977|dfkai/.test(f)) return 1.7143
  // Traditional Chinese sans/kai faces use the PingFang TC class.
  if (/jhenghei|正黑|標楷|biaukai|dfkai|kaiu/.test(f)) return 1.775
  // Traditional/Simplified Arabic are M365 cloud fonts Word downloads and
  // renders with their real metrics (Word probe 2026-08-22)
  if (f.includes('simplified arabic')) return 1.66
  if (f.includes('traditional arabic')) return 1.5
  // Arabic faces: Word for Mac substitutes missing naskh names with Times
  // New Roman (probe 2026-08-13); Iranian B/XB/IR faces (B Mitra, XB Zar…)
  // all substitute the same way (probe 2026-08-13, factor 1.14)
  if (
    /naskh|kufi|arabic|amiri|scheherazade|\b(b|xb|ir)[ -]?(mitra|nazanin|titr|lotus|zar|yekan|koodak|roya|badr|homa|traffic|compset)\b|irlotus/.test(
      f,
    )
  )
    return 1.1429
  // Western single-line factors follow each font's hhea metrics (LO probe):
  // a 4% surplus per line cascades into whole-paragraph pagination drift,
  // so the big Office faces get their real values.
  if (f.includes('times') || f.includes('liberation serif')) return 1.15
  // Georgia Pro (M365 cloud face) renders real with its typo metrics (Word
  // probe 2026-09-17: 9.72/10.8/11.76pt at 10/11/12pt)
  if (f.includes('georgia pro')) return 0.98
  if (f.includes('georgia')) return 1.1375
  // 1.172 = Cambria's Win metrics (1172/1000), probe 2026-08-23 measured
  // 1.1724 at 36pt; the unknown-name fallback below substitutes to Cambria
  // and must stay in lockstep
  if (f.includes('cambria') || f.includes('caladea')) return 1.172
  // Palatino Linotype ships with Office and Word renders it real (probe
  // 2026-08-23: 1.35 = its Win metrics); macOS Palatino is the same design
  // with compact metrics (probed 1.105)
  if (f.includes('palatino linotype')) return 1.35
  if (f.includes('palatino')) return 1.105
  // Nunito Sans is an Office cloud font Word downloads and renders real
  // (probe 2026-08-23: 1.365 = its Win metrics)
  if (f.includes('nunito')) return 1.365
  // Poppins is an M365 cloud font Word downloads and renders real (probe
  // 2026-09-01: exactly 1.500 at 10/12/16/28pt, regular and bold = hhea/typo)
  if (f.includes('poppins')) return 1.5
  // Microsoft New Tai Lue ships with Office (probe 2026-08-23: 1.31 = Win metrics)
  if (f.includes('new tai lue')) return 1.31
  // Helvetica renders real on Word for Mac (PDF embeds it) at 12.6pt @10.5pt
  // single spacing = 1.2 (corpus 2026-09-24); Helvetica Neue stays unprobed
  if (f.includes('helvetica neue')) return 1.0
  if (f.includes('helvetica')) return 1.2
  // Arial Unicode MS carries CJK glyphs with tall metrics (Word probe 2026-08-22)
  if (f.includes('arial unicode')) return 1.74
  if (f === 'arial' || f.startsWith('arial ') || f.includes('liberation sans')) return 1.15
  if (f.includes('calibri') || f.includes('carlito')) return 1.22
  if (f.includes('tahoma')) return 1.2083
  // DejaVu faces are missing and substitute to Verdana (probe 2026-08-23)
  if (f.includes('verdana') || f.includes('dejavu')) return 1.2167
  // consolas first: the mono css chain carries 'Courier New' as fallback
  if (f.includes('consolas')) return 1.1667
  if (f.includes('courier')) return 1.1333
  // Century Gothic / Century ship with Office and render real (probe 2026-08-23)
  if (f.includes('century gothic')) return 1.226
  if (f.includes('century') && !f.includes('gothic')) return 1.206
  // Book Antiqua ships with Office (probe 2026-08-23; the old 1.1 was LO-era)
  if (f.includes('book antiqua')) return 1.21
  // Segoe UI text cuts are M365 cloud fonts Word downloads and renders real:
  // hhea 2210/514/0 over 2048, Word PDF pitch 15.96pt @12pt (probe 2026-09-11);
  // the symbol/emoji and script cuts keep the old value
  if (SEGOE_UI_TEXT_RE.test(f)) return 1.3301
  if (f.includes('segoe')) return 1.15
  if (/nyala|ebrima|abyssinica|ethiopic/.test(f)) return 1.0514
  // Tamil faces: Word renders missing Noto Sans Tamil / Latha with Latha
  // metrics (probe 2026-08-13)
  if (/tamil|latha|vijaya|inaimathi/.test(f)) return 1.6686
  // Faces Word for Mac resolves for real — macOS-installed or Office cloud
  // fonts — keep their own metrics (probe 2026-08-23, prod-corpus sweep)
  if (f.includes('lato')) return 1.2
  if (f.includes('trebuchet')) return 1.1615
  // macOS Supplemental + Office face, hhea 2257/597/0 over 2048; Word pitch
  // 15.75pt @11pt on a regression sample (incl. 0.5pt row border)
  if (f.includes('comic sans')) return 1.3936
  if (f === 'inter' || f.startsWith('inter ')) return 1.21
  if (f.includes('ubuntu')) return 1.15
  if (f.includes('avenir')) return 1.369
  // Office DFonts face Word renders real: hhea 2098/727/0 over 2048 (Word
  // PDF pitch 16.55pt @12pt, 2026-09-24)
  if (f.includes('lucida handwriting')) return 1.3794
  if (f.includes('lucida console')) return 1.0
  if (f.includes('lucida sans')) return 1.179
  if (f.includes('bradley hand')) return 1.25
  if (f.includes('open sans')) return 1.365
  // Roboto and Montserrat are M365 cloud faces Word renders real at their hhea
  // totals (probe 2026-09-17: 11.76/12.96/14.16 and 12.24/13.44/14.64pt at 10/11/12pt)
  if (f.includes('roboto')) return 1.172
  if (f.includes('montserrat')) return 1.219
  // Merriweather (cloud face, hhea 984/-273/0; probe 2026-09-23: 15.12pt @12pt)
  if (f.includes('merriweather')) return 1.257
  if (f.includes('shonar bangla')) return 1.0
  // IRANYekan substitutes to Arial like the Iranian B/XB faces (probe 2026-08-23)
  if (f.includes('iranyekan')) return 1.15
  // missing hangul-named vendor faces substitute into the Batang/SimSun class
  // for KR and Latin runs alike (probe 2026-08-23: 휴먼고딕 → Batang/SimSun 1.30)
  if (/[가-힣]/.test(f)) return 1.3029
  // missing ideograph-named faces substitute SimSun (probe 2026-08-22/23)
  if (/[一-鿿]/.test(f)) return 1.3029
  // unknown Western names: Word for Mac substitutes Cambria (probe 2026-08-23:
  // fabricated names and HCI Poppy both render as Cambria) — same factor as
  // the cambria branch above
  return 1.172
}

/** Word DFonts win ascent (em) of the symbol bullet faces */
const SYMBOL_FACE_ASCENT: Record<string, number> = {
  symbol: 1.0054,
  wingdings: 0.8989,
  'wingdings 2': 0.8433,
  'wingdings 3': 0.9277,
  webdings: 0.7998,
}

/** Descent (em) Word lays the common Latin text faces with (hhea/win, whichever its factor follows) */
const LATIN_DESCENT: Array<[RegExp, number]> = [
  [/calibri|carlito/, 0.2686],
  [/aptos/, 0.2817],
  [/cambria|caladea/, 0.2222],
  [/times|liberation serif/, 0.2163],
  [/arial|helvetica|liberation sans/, 0.2119],
  [/georgia/, 0.2192],
  [/consolas/, 0.251],
  [/courier/, 0.3003],
  [/verdana/, 0.21],
  [/tahoma/, 0.2065],
  [/segoe ui/, 0.251],
  [/roboto/, 0.25],
  [/lato/, 0.213],
  [/montserrat/, 0.251],
  [/merriweather/, 0.273],
  [/open sans/, 0.293],
]

/**
 * Natural height (pt) of a list item's first line when a symbol-font bullet
 * sits on it, or null when the text face alone is as tall. Word sizes a line
 * by the max ascent plus the max descent of the faces on it, so Symbol (ascent
 * 1.0054em, above every Latin text face) lifts bullet lines: probe 2026-09-17,
 * Aptos 10pt text + Symbol 10.5pt bullet at 1.15 = 15.12-15.36pt against
 * 14.0pt text-only lines; Cambria 11pt + Symbol 11pt = 15.36-15.6 vs 14.9.
 */
export function symbolBulletLinePt(
  symbolFont: string,
  markerPt: number,
  textFont: string | null,
  textPt: number,
): number | null {
  const asc = SYMBOL_FACE_ASCENT[symbolFont.trim().toLowerCase()]
  if (asc === undefined || !(markerPt > 0) || !(textPt > 0)) return null
  const f = (textFont ?? '').toLowerCase()
  const desc =
    embeddedLineBoxes.get(f.normalize('NFKC').trim())?.descent ??
    LATIN_DESCENT.find(([re]) => re.test(f))?.[1] ??
    0.25
  const line = asc * markerPt + desc * textPt
  if (line <= lineHeightFactor(textFont ?? 'Calibri') * textPt + 0.01) return null
  return Math.round(line * 1000) / 1000
}

/**
 * Factor for run-declared Noto/Source Han regional variants missing on this
 * platform, for CJK text only. JP/SC/TC are Word-probed (2026-08-13): Word
 * for Mac substitutes SimSun at single spacing (SIMSUN_LINE_FACTOR; 10/10.5pt,
 * grid and no-grid), explicit multiples scale linearly. KR reuses the
 * KO_FONT_RE value. Latin consumers (latinParaFactor, --doc-line-factor-latin)
 * must NOT use this: Cyrillic/Latin text under these names passes through
 * unicode-range aliases to proportional Latin glyphs where 1.2 matches Word
 * (sample 40).
 */
export const NOTO_HAN_REGIONAL_RE =
  /^(?:noto|source han) (?:sans|serif)(?: cjk)? ?(jp|kr|sc|cn|tc|tw|hk)\b/

export function cjkDeclaredLineFactor(fontFamily: string): number | null {
  const krName = krNameLineFactor(fontFamily)
  if (krName !== null) return krName
  const m = NOTO_HAN_REGIONAL_RE.exec(fontFamily.toLowerCase())
  if (!m) return null
  if (m[1] === 'kr') return lineHeightFactor(fontFamily)
  return SIMSUN_LINE_FACTOR
}

/**
 * Word probe 2026-08-13: SimSun (the substitute for missing JP/SC/TC
 * faces) lacks ・ U+30FB and 〜 U+301C; Word falls back to Microsoft YaHei for
 * them and lifts the whole line to 1.7143 × size (13.68pt → 18.0pt @10.5pt).
 * KR (Batang class, also 1.3029) is unprobed and excluded.
 */
export const SIMSUN_GAP_CHAR_RE = /[・〜]/
export const SIMSUN_GAP_LINE_FACTOR = 1.7143

export function simsunGapLineFactor(fontFamily: string): number | null {
  const f = fontFamily.toLowerCase()
  // Korean faces (named or hangul-lettered) substitute Batang-ward, not SimSun
  if (/[가-힣ᄀ-ᇿ㄰-㆏]/.test(f.normalize('NFKC')) || KO_FONT_RE.test(f.normalize('NFKC'))) {
    return null
  }
  if (cjkDeclaredLineFactor(fontFamily) === SIMSUN_LINE_FACTOR) return SIMSUN_GAP_LINE_FACTOR
  if (f.includes('simsun') || f.includes('nsimsun') || f.includes('宋体')) {
    return SIMSUN_GAP_LINE_FACTOR
  }
  return null
}

// ─── opentype.js precise metrics (interface ready; F1 falls back to heuristics) ─────

export interface OpentypeFontLike {
  unitsPerEm: number
  ascender: number
  descender: number
  getAdvanceWidth(text: string, fontSize: number): number
  charToGlyphIndex?(char: string): number
}

export class OpentypeMetrics implements FontMetricsProvider {
  constructor(
    private fontResolver: (style: RunStyle) => OpentypeFontLike | undefined,
    private fallback: FontMetricsProvider = new HeuristicMetrics(),
  ) {}

  metrics(style: RunStyle): FontMetrics {
    const font = this.fontResolver(style)
    if (!font) return this.fallback.metrics(style)
    const scale = style.fontSizePx / font.unitsPerEm
    const ascent = font.ascender * scale
    const descent = Math.abs(font.descender) * scale
    return { ascent, descent, lineHeight: ascent + descent }
  }

  measure(text: string, style: RunStyle): number {
    const font = this.fontResolver(style)
    if (!font) return this.fallback.measure(text, style)
    try {
      if (font.charToGlyphIndex) {
        for (const ch of text) {
          if (font.charToGlyphIndex(ch) === 0) return this.fallback.measure(text, style)
        }
      }
      return font.getAdvanceWidth(text, style.fontSizePx)
    } catch {
      return this.fallback.measure(text, style)
    }
  }
}

// ─── Line-height rule semantics ─────────────────────────────────────────────

export const TWIPS_TO_PX = 96 / 1440

/**
 * ε (fraction of a cell) so a needed height marginally past a cell boundary
 * stays in the lower cell. Word derives suggested grid pitches from the body
 * font's own line height, so needed == pitch equality is common and our probed
 * factors can land a hair above it: Yu Mincho 10.5pt on a 302-twip grid takes
 * one cell in Word although 1.44em = 15.12pt exceeds the 15.1pt pitch
 * (probe 2026-08-22); known legitimate two-cell cases sit ≥3% past the pitch.
 */
export const GRID_SNAP_EPS = 0.004

/**
 * Ceil a line height UP to whole grid cells. Single source for docGrid line
 * snapping: the pagination model calls it directly and cssGridLineExpr emits
 * the same formula (ε included) as a CSS round(up) — keep them in lockstep.
 */
export function snapLineToPitch(heightPx: number, pitchPx: number): number {
  return pitchPx > 0 ? Math.ceil(heightPx / pitchPx - GRID_SNAP_EPS) * pitchPx : heightPx
}

/**
 * Compute a single line's height (px) per Word's line-height rules.
 *
 * @param naturalLineH the font's natural line height (ascent+descent, px)
 * @param lineRule      'auto'|'atLeast'|'exact'
 * @param lineRawTwips  raw w:spacing w:line twips (auto = multiple of 240; atLeast/exact = absolute)
 * @param docGrid       the section docGrid (optional; when present, round to linePitch)
 */
export function computeLineHeight(
  naturalLineH: number,
  lineRule: 'auto' | 'atLeast' | 'exact' | undefined,
  lineRawTwips: number | undefined,
  docGrid: DocGrid | undefined,
): number {
  // typed line grid (Word probe 2026-08-22, 15 cases): an auto multiple scales
  // the PITCH (the product does not re-snap: 1.5 x 15.6pt grid = 23.4pt), and
  // no non-exact line is shorter than its grid-snapped single height —
  // max(rule value, snapped single). Holds for mult < 1 and atLeast; exact
  // never snaps; w:snapToGrid=0 opts a paragraph out (pitch 0 here).
  const pitchPx =
    docGrid && (docGrid.type === 'lines' || docGrid.type === 'linesAndChars') && docGrid.linePitch
      ? docGrid.linePitch * TWIPS_TO_PX
      : 0
  const snapped = snapLineToPitch(naturalLineH, pitchPx)

  if (lineRule === 'exact' && lineRawTwips !== undefined) {
    // fixed line height: use the specified value regardless of font size
    return lineRawTwips * TWIPS_TO_PX
  }
  if (lineRule === 'atLeast' && lineRawTwips !== undefined) {
    // line="0" atLeast is the one non-exact form that never snaps: natural
    // height (Word probe 2026-09-11: Meiryo UI 10pt on a 350-twip grid lays
    // 16.56pt, not the 17.5pt cell; atLeast 200/330 still floor at the cell)
    if (lineRawTwips === 0) return naturalLineH
    // at least: the floor value at face value, but never below the snapped
    // single height (snapped == natural when there is no grid)
    return Math.max(lineRawTwips * TWIPS_TO_PX, snapped)
  }
  if (lineRule === 'auto' && lineRawTwips !== undefined) {
    const mult = lineRawTwips / 240
    return pitchPx > 0 ? Math.max(mult * pitchPx, snapped) : naturalLineH * mult
  }
  // default (no lineRule): single spacing on the grid
  return snapped
}
