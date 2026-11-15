// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { DocGrid, Run } from '@gladoffice/docx-engine'
import {
  KO_FONT_RE,
  lineHeightFactor,
  cjkDeclaredLineFactor,
  SIMSUN_GAP_LINE_FACTOR,
  TWIPS_TO_PX,
  GRID_SNAP_EPS,
} from './font-metrics'
import { krNameLineFactor } from './font-availability'
import { isCjk, isHangul } from './autospace'
import { isCjkFontName } from './simulate'

/** Text contains CJK characters (decides the line-height factor: CJK lines measure ~1.3em per Chinese font metrics) */
export function textHasCjk(text: string): boolean {
  for (const ch of text) {
    if (isCjk(ch.codePointAt(0) ?? 0)) return true
  }
  return false
}

/** Text contains hangul (Korean paragraphs take the Korean line factor, not the 1.3 Chinese one) */
export function textHasHangul(text: string): boolean {
  for (const ch of text) {
    if (isHangul(ch.codePointAt(0) ?? 0)) return true
  }
  return false
}

/** Text carries non-CJK ink: any character that is neither CJK nor whitespace */
export function textHasLatinInk(text: string): boolean {
  for (const ch of text) {
    if (!/\s/.test(ch) && !isCjk(ch.codePointAt(0) ?? 0)) return true
  }
  return false
}

/**
 * Maximal CJK stretches of a text (UTF-16 offsets); spaces between two CJK
 * characters join them so a Korean phrase is one stretch, while any other
 * character ends it. lineFactorLive lifts each stretch to its East Asian factor.
 */
export function cjkScriptRanges(text: string): Array<{ from: number; to: number }> {
  const ranges: Array<{ from: number; to: number }> = []
  let start = -1
  let end = -1
  let i = 0
  for (const ch of text) {
    if (isCjk(ch.codePointAt(0) ?? 0)) {
      if (start < 0) start = i
      end = i + ch.length
    } else if (start >= 0 && ch !== ' ' && ch !== '\u00a0') {
      ranges.push({ from: start, to: end })
      start = -1
    }
    i += ch.length
  }
  if (start >= 0) ranges.push({ from: start, to: end })
  return ranges
}

/** Per-paragraph --doc-line-factor value by script (approximates Word's max-of-inline-fonts line height) */
export function paraLineFactorCss(text: string): string {
  if (textHasHangul(text)) return 'var(--doc-line-factor-kr,1.3029)'
  if (textHasCjk(text)) return 'var(--doc-line-factor-cjk,1.7)'
  return 'var(--doc-line-factor-latin,1.2)'
}

/** Run[] port of extensions' latinParaFactor (declared run fonts override the doc factor). */
export function latinRunsFactor(runs: Run[], scriptVar: string): string {
  let declaredMax = 0
  let undeclared = false
  for (const run of runs) {
    // ascii slot only, like extensions' latinParaFactor: an eastAsia-only
    // declaration must not set a Latin line's factor
    const family = run.fontAscii
    if (family) declaredMax = Math.max(declaredMax, lineHeightFactor(family))
    else undeclared = true
  }
  if (declaredMax <= 0) return scriptVar
  return undeclared ? `max(${scriptVar}, ${declaredMax})` : String(declaredMax)
}

/** Per-paragraph --doc-line-factor from runs (Run[] port of extensions' paraLineFactor). */
export function runsLineFactor(runs: Run[], text: string): string {
  const scriptVar = paraLineFactorCss(text)
  if (!textHasCjk(text)) return latinRunsFactor(runs, scriptVar)
  let declaredMax = 0
  let undeclaredCjk = false
  for (const run of runs) {
    if (!textHasCjk(run.text)) continue
    const family = run.eaSlotEmpty === true ? null : (run.font ?? run.fontAscii)
    if (family && isCjkFontName(family)) {
      declaredMax = Math.max(declaredMax, cjkDeclaredLineFactor(family) ?? lineHeightFactor(family))
    } else undeclaredCjk = true
  }
  if (declaredMax <= 0) return scriptVar
  return undeclaredCjk ? `max(${scriptVar}, ${declaredMax})` : String(declaredMax)
}

/** --doc-line-factor-kr source: the document's East Asian face when Korean, else the Batang-class default */
export function krLineFactor(fontFamily: string | undefined): number {
  if (!fontFamily) return 1.3029
  const krName = krNameLineFactor(fontFamily)
  if (krName !== null) return krName
  return isKoreanFontName(fontFamily) ? lineHeightFactor(fontFamily) : 1.3029
}

export function isKoreanFontName(fontFamily: string): boolean {
  return KO_FONT_RE.test(fontFamily.normalize('NFKC'))
}

/**
 * Word line spacing → editing-canvas CSS line-height value (shared by extensions/docStyleCss).
 *
 * Line rules: auto = multiple × font natural line height; atLeast = max(natural, N); exact = N.
 * Auto/multiple emits a UNITLESS number (var(--doc-line-factor) × multiple):
 * numbers inherit by value and rescale with each run's own font size, matching
 * Word's tallest-run-per-line rule (a length computed at the paragraph would
 * inherit into larger runs and collapse their lines).
 *
 * docGrid (Word probe, 2026-08-22): in sections with a typed line grid
 * (w:docGrid lines/linesAndChars) an auto multiple scales the PITCH (the
 * product does not re-snap) and no non-exact line is shorter than its
 * grid-snapped single height: max(mult x pitch, snapped single). atLeast is
 * max(value, snapped single); exact never snaps; w:snapToGrid=0 opts a
 * paragraph out. (The earlier snap-then-multiply order was an LO artifact.)
 * round() needs a length, so grid snapping cannot be unitless: docStyleCss
 * declares --doc-line-grid (cssGridLineExpr) on every element of typed-grid
 * documents, and auto/multiple line heights resolve it ahead of the unitless
 * fallback. Per-element declaration keeps per-paragraph --doc-line-factor /
 * --doc-grid-pitch overrides live (a value inherited from .doc-page would
 * freeze the vars substituted there).
 */
const GRID_PITCH = 'var(--doc-grid-pitch,0.0001px)'

/** grid-snapped single-line height; docStyleCss assigns it to --doc-line-grid in typed-grid docs.
 *  CSS mirror of snapLineToPitch (same ε); 1em is the paragraph's own font size —
 *  Word snaps by the tallest run per line, one line-height per paragraph is our simplification. */
export function cssGridLineExpr(): string {
  return `round(up, calc(var(--doc-line-factor,1.2) * 1em - ${GRID_PITCH} * ${GRID_SNAP_EPS}), ${GRID_PITCH})`
}

/** typed-grid padding of an inline picture/chart block (--doc-obj-h = object
 *  height): the line takes whole cells and the object sits centred in them
 *  (Word: a 279pt chart on an 18pt grid holds 288pt, 4.5pt free above and below) */
export function cssGridObjectPadExpr(): string {
  return `calc((round(up, var(--doc-obj-h) - ${GRID_PITCH} * ${GRID_SNAP_EPS}, ${GRID_PITCH}) - var(--doc-obj-h)) / 2)`
}

/** grid line height with the auto multiple applied (Word probe 2026-08-22):
 *  max(mult x pitch, grid-snapped single). docStyleCss assigns it to
 *  --doc-line-max in typed-grid docs; emitters keep --doc-line-mult on the
 *  same element in sync with the multiple they resolve. */
export function cssGridLineMaxExpr(): string {
  return `max(calc(${GRID_PITCH} * var(--doc-line-mult,1)), ${cssGridLineExpr()})`
}

/** SimSun-gap lifted line (・/〜 runs): max(mult x pitch, grid-snapped boosted
 *  single), mirroring computeLineHeight with the 1.7143em lift as natural
 *  height. --doc-grid-single-mult (1 in typed-grid docs, absent otherwise)
 *  keeps the non-grid value at boosted x mult. */
export function cssSimsunGapLineExpr(multiple: number): string {
  const single = `round(up, calc(${SIMSUN_GAP_LINE_FACTOR} * 1em - ${GRID_PITCH} * ${GRID_SNAP_EPS}), ${GRID_PITCH})`
  if (multiple === 1) return single
  return `max(calc(${GRID_PITCH} * ${multiple}), calc(${single} * var(--doc-grid-single-mult,${multiple})))`
}

/** single-spacing line height: snapped length in typed-grid docs, unitless factor otherwise */
export function cssGridLineBase(): string {
  return 'var(--doc-line-grid,var(--doc-line-factor,1.2))'
}

/**
 * Paragraph strut font-size from run-declared sizes. Word sizes each line by
 * the runs on it: mixed run sizes keep the shrink-only clamp (a grown strut
 * would inflate smaller-run lines), but a uniform run size IS every line's
 * size, so the strut grows to match — left at the inherited size, a larger
 * uniform run rides above the strut's half-leading and the union line box
 * outgrows its height by ~1px/line (under a docGrid that pushed prod-sas 003's
 * last two page-1 lines out).
 */
export function strutFontCss(strut: { halfPoints: number; uniform: boolean }): string[] {
  return [
    `--doc-strut:${strut.halfPoints / 2}pt`,
    strut.uniform ? 'font-size:var(--doc-strut)' : 'font-size:min(var(--doc-strut), 1em)',
  ]
}

/**
 * Paragraph space before/after (pt) as a CSS margin value. Word keeps
 * paragraph spacing at face value even under a typed grid (probe 2026-08-13:
 * before 4.5/10/18/24pt all render as written on an 18pt grid); the earlier
 * round-down-to-grid-cells behavior was an LO artifact.
 */
export function cssGridSpacingPt(pt: number): string {
  return `${pt.toFixed(1)}pt`
}

/**
 * Word's HTML "auto" paragraph spacing (w:beforeAutospacing/w:afterAutospacing):
 * a fixed 14pt regardless of font size (probe 2026-08-23: 11pt and 17pt runs both
 * 14pt; adjacent auto margins collapse; 0 between two list items).
 */
export const WORD_AUTO_SPACING_PT = 14

/** space-only run text: never sizes a line, the paragraph mark does (Word probe 2026-09-11) */
export const SPACE_ONLY_RE = /^[ \u00a0\u3000]+$/

/** an exact rule caps every run's line box at the rule (--doc-lh-cap, styles.css .doc-lh-fixed span) */
export function cssExactLineCap(
  lineRule: 'auto' | 'atLeast' | 'exact' | undefined,
  lineRawTwips: number | undefined,
): string | null {
  return lineRule === 'exact' && lineRawTwips ? `${(lineRawTwips / 20).toFixed(1)}pt` : null
}

export function cssLineHeight(
  lineRule: 'auto' | 'atLeast' | 'exact' | undefined,
  lineRawTwips: number | undefined,
  lineSpacing: number | undefined,
): string | null {
  const FACTOR = 'var(--doc-line-factor,1.2)'
  if (lineRule === 'exact' && lineRawTwips) return `${(lineRawTwips / 20).toFixed(1)}pt`
  if (lineRule === 'atLeast' && lineRawTwips != null) {
    // atLeast: face value, but never below the grid-snapped single height
    // (Word probe 2026-08-22); line="0" atLeast is natural height off the grid
    if (lineRawTwips === 0) return `calc(${FACTOR} * 1em)`
    return `max(${(lineRawTwips / 20).toFixed(1)}pt, var(--doc-line-grid, calc(${FACTOR} * 1em)))`
  }
  const m = lineSpacing ?? (lineRule === 'auto' && lineRawTwips ? lineRawTwips / 240 : undefined)
  // typed-grid docs resolve --doc-line-max (mult x pitch, floored at the
  // snapped single; --doc-line-mult on the same element carries m); elsewhere
  // the unitless factor scales per run like before
  if (m) return m === 1 ? cssGridLineBase() : `var(--doc-line-max, calc(${FACTOR} * ${m}))`
  return null
}

/**
 * --doc-lead-top override of a fixed line rule (Word probe 2026-09-23: an atLeast
 * line bottom-aligns its glyphs, exact keeps the CSS centre); styles.css derives
 * the auto-multiple shift from --doc-line-mult, `initial` releases an inherited override.
 */
export function cssLeadTop(
  lineRule: 'auto' | 'atLeast' | 'exact' | undefined,
  lineRawTwips: number | undefined,
  lineSpacing: number | undefined,
): string | null {
  if (lineRule === 'exact' && lineRawTwips) return '0px'
  if (lineRule === 'atLeast' && lineRawTwips != null) {
    if (lineRawTwips === 0) return '0px'
    return `max(0px, (${(lineRawTwips / 20).toFixed(1)}pt - var(--doc-line-grid, calc(var(--doc-line-factor,1.2) * 1em))) / 2)`
  }
  return cssAutoLineMult(lineRule, lineRawTwips, lineSpacing) ? 'initial' : null
}

/** auto/multiple factor of a spacing declaration (grid span snapping scales by it) */
export function cssAutoLineMult(
  lineRule: 'auto' | 'atLeast' | 'exact' | undefined,
  lineRawTwips: number | undefined,
  lineSpacing: number | undefined,
): number | undefined {
  if (lineRule === 'exact' || lineRule === 'atLeast') return undefined
  return lineSpacing ?? (lineRule === 'auto' && lineRawTwips ? lineRawTwips / 240 : undefined)
}

/**
 * The auto line multiple a rendered paragraph lays out with. Per-paragraph
 * declarations live in the inline style; style-level and document-default
 * multiples cascade through the computed style. Fixed-height lines (direct
 * exact/atLeast = .doc-lh-fixed, style-level = --doc-line-fixed) count as 1
 * unless a direct auto override re-declares the inline multiple.
 */
export function autoLineMultOf(el: HTMLElement): number {
  if (el.classList.contains('doc-lh-fixed')) return 1
  const inlineMult = el.style.getPropertyValue('--doc-line-mult')
  if (inlineMult) return parseFloat(inlineMult) || 1
  const cs = getComputedStyle(el)
  const fixed =
    el.style.getPropertyValue('--doc-line-fixed') || cs.getPropertyValue('--doc-line-fixed')
  if (fixed.trim() === '1') return 1
  return parseFloat(cs.getPropertyValue('--doc-line-mult')) || 1
}

/**
 * Space-before/space-after in px. Word keeps paragraph spacing at face value
 * even under a typed grid (probe 2026-08-13), so no grid quantization.
 */
export function snapSpacingToGrid(spacingTwips: number, _docGrid: DocGrid | undefined): number {
  return spacingTwips * TWIPS_TO_PX
}
