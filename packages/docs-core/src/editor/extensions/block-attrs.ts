// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import type { DOMOutputSpec, Node as PmNode } from '@tiptap/pm/model'
import {
  cjkDeclaredLineFactor,
  cjkScriptRanges,
  cssFontFamily,
  cssRunFontFamily,
  eaStrutFaceName,
  cssGridSpacingPt,
  cssLeadTop,
  cssLineHeight,
  cssExactLineCap,
  isCjkFontName,
  lineHeightFactor,
  paraLineFactorCss,
  SPACE_ONLY_RE,
  strutFontCss,
  textHasCjk,
  textHasHangul,
  textHasLatinInk,
  WORD_AUTO_SPACING_PT,
} from '../../line-metrics'
import { textAlignDecl } from '../text-effects'
import { hexColor } from '../text-color'
import { t } from '../../i18n/locale'
import type { AutoSpace, TabStop, ParaFrame, TextFlowDirection } from '@gladoffice/docx-engine'
import { paraBorderCss, paraBorderPadding, paraBorderPaddingDecls } from '../hf-dom'
import {
  endIndentDecls,
  firstLineDecls,
  paraBoxDecls,
  sideLineDecls,
  startIndentDecls,
} from '../para-box'
import { paraFrameCss } from '../para-frame'
import { DK_SIDE, dkBackground, dkBorder } from '../dark-page'
import { fillInk } from '../shading-ink'

/**
 * Custom schema mirroring the docx-engine Block model 1:1.
 * Every top-level node carries `docxIndex` (patch anchor, null = new) and
 * `aiChanged` (diff highlighting for AI edits).
 */
export const anchorAttrs = {
  docxIndex: { default: null as number | null },
  /** a section ends with this paragraph; of the halves of a split, with the last */
  sectionBreak: { default: false },
  /** a table cell paragraph's index in its cell as opened; both halves of an Enter keep it, so
   *  the save puts them back where the original was (inside its content control) */
  cellSource: { default: null as number | null },
  /** made by Enter at the very start of the cell paragraph of that cellSource: it goes before it */
  cellBefore: { default: false },
  /** JSON of the block content control around this cell paragraph as opened (TableParagraph
   *  control): the SDT extension draws it; the save keeps the control from the cell's bytes */
  cellSdt: { default: null as string | null },
  styleId: { default: null as string | null },
  aiChanged: { default: false },
  /** user bookmark names starting in this paragraph */
  bookmarks: { default: null as string[] | null, keepOnSplit: false },
  /** Word internal bookmarks (_Ref/_Toc…): kept out of the bookmark manager, written back verbatim on paragraph rebuild so cross-references don't break */
  hiddenBookmarks: { default: null as string[] | null, keepOnSplit: false },
  /** Endpoints of cross-paragraph comment ranges (only one end in this paragraph); written back on paragraph rebuild to avoid orphan marks */
  commentStarts: { default: null as string[] | null },
  commentEnds: { default: null as string[] | null },
  align: { default: null as string | null },
  lineSpacing: { default: null as number | null },
  /** Word line-spacing rule (auto/atLeast/exact); null = auto */
  lineRule: { default: null as string | null },
  /** Raw w:spacing w:line twips (used by atLeast/exact) */
  lineRawTwips: { default: null as number | null },
  /** w:snapToGrid: false only when explicitly off (opts out of docGrid snapping) */
  snapToGrid: { default: null as boolean | null },
  indentLeft: { default: null as number | null },
  indentRight: { default: null as number | null },
  indentFirstLine: { default: null as number | null },
  spaceBefore: { default: null as number | null },
  spaceAfter: { default: null as number | null },
  /** sides set in characters or lines (para-units.ts); never filled on open, the save keeps the file's own */
  paraUnits: { default: null as Record<string, [number, number]> | null },
  /** w:beforeAutospacing / w:afterAutospacing: Word's HTML auto spacing (14pt) replaces
      the literal; false = explicit "0" overriding a style-chain auto */
  spaceBeforeAuto: { default: null as boolean | null },
  spaceAfterAuto: { default: null as boolean | null },
  /** w:contextualSpacing on the pPr itself; false = explicit off overriding the style */
  contextualSpacing: { default: null as boolean | null },
  /** pagination flags on the pPr itself (tri-state; null = the style's value shows through) */
  keepNext: { default: null as boolean | null },
  keepLines: { default: null as boolean | null },
  widowControl: { default: null as boolean | null },
  suppressLineNumbers: { default: null as boolean | null },
  // never copied to the second half of an Enter split: Word's page break is a
  // character before the paragraph content, so a newline must not clone the
  // break onto the new paragraph
  pageBreakBefore: { default: false, keepOnSplit: false },
  /** RTL paragraph (w:bidi); align is already the visual value */
  bidi: { default: false },
  /** render-only RTL inferred from run w:rtl / RTL script when w:bidi is absent
      (HTML-converted docs); align is the visual value as-is, never saved */
  bidiInferred: { default: false },
  /** CJK-Latin/digit auto spacing (w:autoSpaceDE/DN); null = Word default on. One of the two
      alone ('latin', 'digits') shows as on */
  autoSpace: { default: null as AutoSpace | null },
  /** w:wordWrap; false = hangul words may break between syllables (Word's allow-word-split option) */
  wordWrap: { default: null as boolean | null },
  /** w:overflowPunct; false = a line-end CJK stop never hangs into the margin */
  overflowPunct: { default: null as boolean | null },
  /** paragraph-style chain w:lang w:eastAsia; runs without their own value inherit it */
  eaLang: { default: null as string | null },
  shadingFill: { default: null as string | null },
  /** display-only pattern-shading blend (w:shd pctNN); never saved back */
  shadingDisplay: { default: null as string | null },
  /** explicit w:shd fill=auto: cancels the style's shading (display-only) */
  shadingClear: { default: null as boolean | null },
  /** sides a direct w:pBdr resets to none: cancels the style-level border (display-only) */
  borderReset: { default: null as string | null },
  /** w:sz (half-points) of the paragraph mark / dropped empty runs; sizes the line of run-less paragraphs */
  emptyRunSize: { default: null as number | null },
  /** w:rFonts of the paragraph mark / dropped empty runs; faces the line of run-less paragraphs */
  emptyRunFont: { default: null as string | null },
  /** w:sz (half-points) of the paragraph mark; sizes the list marker */
  markSize: { default: null as number | null },
  /** {bold?,italic?,color?} JSON of the paragraph mark, for the list marker (display-only) */
  markLook: { default: null as string | null },
  /** last paragraph of a w:hideMark cell: its mark does not size the line (display-only) */
  markHidden: { default: false, keepOnSplit: false },
  /** a hidden mark (style separator): the next paragraph goes on in its line (display-only) */
  runsOn: { default: null as true | null, keepOnSplit: false },
  /** subset of "tblr": which sides have a single-line border */
  borders: { default: null as string | null },
  /** JSON per-side {color?,szPt?} for `borders` (w:pBdr declared look) */
  borderLines: { default: null as string | null },
  /** custom tab stops JSON: Array<{pos:number,val:string,leader?:string}> */
  tabStops: { default: null as string | null },
  /** drop cap: JSON {type:'drop'|'margin',lines:number} */
  dropCap: { default: null as string | null },
  /** positioned frame: JSON ParaFrame (w:framePr) */
  frame: { default: null as string | null },
  /** w:pPr w:textDirection: tbRl | tbRlV | btLr (rendered inside frames) */
  textDirection: { default: null as string | null },
  /** SDT shell: JSON SdtShell (alias, tag, controlType, openXml, closeXml) */
  sdtShell: { default: null as string | null },
  /** JSON {author,date?,id?} when the paragraph has a pPrChange tracked format change */
  pPrChange: { default: null as string | null },
  /** the file's own w:pPrChange was rejected: the save starts from its old properties, which also
   *  hold what Docs has no field for */
  pPrRejected: { default: null as true | null },
  /** JSON {author,date?,id?} when the paragraph mark is a tracked deletion (w:pPr/w:rPr/w:del) */
  paraMarkDel: { default: null as string | null },
  /** the same for a tracked insertion; a mark moved away or here has `move` as well */
  paraMarkIns: { default: null as string | null },
  /** JSON marks snapshot for an empty block's caret (Word's pilcrow
      formatting): stamped while the caret holds stored marks in an empty
      block, restored as storedMarks when the caret re-enters bare — arrow
      navigation must not drop the pending format */
  caretMarks: { default: null as string | null },
}

/** Word lays a space-only paragraph out like an empty one: the mark sizes the line;
 *  page/column breaks beside the spaces keep it mark-sized */
export function isSpaceOnlyParagraph(node: {
  textContent?: string
  childCount?: number
  descendants?: PmNode['descendants']
}): boolean {
  if (!node.childCount || !node.descendants || !SPACE_ONLY_RE.test(node.textContent ?? ''))
    return false
  let textOnly = true
  node.descendants((child) => {
    const pageOrColBreak =
      child.type.name === 'hardBreak' && !!(child.attrs.pageBreak || child.attrs.colBreak)
    if (!child.isText && !pageOrColBreak) textOnly = false
    return false
  })
  return textOnly
}

/** a run of spaces or tabs only: Word ignores its size for the line (styles.css .doc-ws-run) */
const WHITESPACE_RUN_RE = /^[ \t\u00a0\u3000]+$/

/** Max explicit run size (half-points, plus size uniformity) when *every* text child declares one, else null.
 *  Any run inheriting the body size keeps the inherited strut (conservative: never shrinks a line Word would keep tall). */
export function explicitStrutHalfPoints(node: {
  descendants?: PmNode['descendants']
}): { halfPoints: number; uniform: boolean } | null {
  if (!node.descendants) return null
  // a leading page break's line stays on the page before, sized by the break run alone
  // (Word; use_of_force_technical_report_fr's 50 pt heading after a Heading 1 break line)
  const lead = (node as { firstChild?: PmNode | null }).firstChild
  if (lead?.attrs.pageBreak) {
    const sz = lead.marks.find((m) => m.attrs.sizeHalfPoints)?.attrs.sizeHalfPoints as number
    return sz ? { halfPoints: sz, uniform: false } : null
  }
  let max: number | null = null
  let min: number | null = null
  let inherited = false
  node.descendants((child) => {
    if (inherited) return false
    if (!child.isText) return true
    // space- and tab-only runs never size a line (Word probe 2026-09-11; Word's PDF of
    // prison-population-monthly-*: 12 pt tab runs leave 8 pt rows at 9.2 pt)
    if (WHITESPACE_RUN_RE.test(child.text ?? '')) return false
    const sz = child.marks.find((m) => m.type.name === 'docTextStyle')?.attrs.sizeHalfPoints as
      number | null | undefined
    if (sz == null) inherited = true
    else {
      max = Math.max(max ?? 0, sz)
      min = Math.min(min ?? Infinity, sz)
    }
    return false
  })
  return inherited || max === null ? null : { halfPoints: max, uniform: max === min }
}

/**
 * Latin paragraphs: runs declaring a font override the doc-level factor with that
 * face's metric (Word sizes lines by run fonts, not the docDefaults face — a
 * Cambria-themed doc whose runs all say Calibri lays out at 1.22, not 1.17);
 * runs inheriting the body face keep the doc var via max().
 */
function latinParaFactor(
  node: { descendants?: PmNode['descendants'] },
  scriptVar: string,
  latinInkOnly = false,
): string {
  if (!node.descendants) return scriptVar
  let declaredMax = 0
  let undeclared = false
  node.descendants((child) => {
    if (!child.isText) return true
    if (latinInkOnly && !textHasLatinInk(child.text ?? '')) return false
    const attrs = child.marks.find((m) => m.type.name === 'docTextStyle')?.attrs
    // ascii/hAnsi slot only: Word lays Latin text with the (possibly inherited)
    // ascii face, so an eastAsia-only declaration (attrs.font) must not drag
    // its factor onto a Latin line (EA "Arial Unicode MS" = 1.74, sample 13)
    const family = attrs?.fontAscii as string | null | undefined
    if (family) declaredMax = Math.max(declaredMax, lineHeightFactor(family))
    else undeclared = true
    return false
  })
  if (declaredMax <= 0) return scriptVar
  return undeclared ? `max(${scriptVar}, ${declaredMax})` : String(declaredMax)
}

/** Paragraph font-family follows the runs when every text run declares one:
 *  Chromium's line box is the union of the strut (paragraph font) and run boxes,
 *  so a paragraph face with a taller ascent than the runs' inflates every line
 *  past the computed line-height. No run inherits the face, so only the strut
 *  (and list markers without their own font) changes. */
export function paraDeclaredFontFamily(node: {
  descendants?: PmNode['descendants']
}): string | null {
  if (!node.descendants) return null
  let first: string | null = null
  let strutEa: string | null = null
  let inherited = false
  node.descendants((child) => {
    if (inherited) return false
    if (!child.isText) return true
    const attrs = child.marks.find((m) => m.type.name === 'docTextStyle')?.attrs
    const ea = attrs?.font ? String(attrs.font) : null
    const ascii = attrs?.fontAscii ? String(attrs.fontAscii) : null
    if (!ea && !ascii) {
      inherited = true
      return false
    }
    // same chain the run's span renders, so the strut face equals the run face
    first ??= cssRunFontFamily(ascii, ea)
    // CJK text renders in the run's EA span, whose primary face is not the
    // chain's Latin head: the EA face's strut metrics lead instead
    // (the same strut leads the run spans, marks.ts docTextStyle)
    const runEa = attrs?.eastAsiaFont ? String(attrs.eastAsiaFont) : ea
    if (!strutEa && runEa && !attrs?.eaSlotEmpty && isCjkFontName(runEa)) strutEa = runEa
    return false
  })
  if (inherited || !first) return null
  return strutEa ? `'${eaStrutFaceName(strutEa)}',${first}` : first
}

/** Mixed paragraph: some runs declare a CJK-named face, others inherit. The
 *  strut cannot take the declared family wholesale (inherited Latin text would
 *  change face), so typed-grid docs align its geometry through the glyphless
 *  metrics face instead (doc-style-css .doc-grid-strut; inert elsewhere). */
function paraMixedDeclaredCjk(node: { descendants?: PmNode['descendants'] }): boolean {
  if (!node.descendants) return false
  let declaredCjk = false
  let inherited = false
  node.descendants((child) => {
    if (declaredCjk && inherited) return false
    if (!child.isText) return true
    const attrs = child.marks.find((m) => m.type.name === 'docTextStyle')?.attrs
    const family = (attrs?.font ?? attrs?.fontAscii) as string | null | undefined
    if (!family) inherited = true
    else if (isCjkFontName(family)) declaredCjk = true
    return false
  })
  return declaredCjk && inherited
}

/** .doc-ea-strut: inheriting paragraphs whose CJK stretches render through the
 *  --doc-east-asian-font spans, a primary face other than the strut's. Only
 *  documents whose EA face carries a Word metric alias style it (doc-style-css). */
export function eaStrutClass(node: {
  textContent?: string
  descendants?: PmNode['descendants']
}): string | undefined {
  if (paraMixedDeclaredCjk(node)) return 'doc-grid-strut'
  return textHasCjk(node.textContent ?? '') ? 'doc-ea-strut' : undefined
}

/**
 * Per-paragraph --doc-line-factor value: CJK runs with a declared font take that
 * font's LO-metric factor (max over runs); undeclared CJK runs keep the
 * document-level CJK var; non-CJK paragraphs keep the script-based guess.
 */
export function paraLineFactor(node: {
  textContent?: string
  descendants?: PmNode['descendants']
}): string {
  const scriptVar = paraLineFactorCss(node.textContent ?? '')
  if (!node.descendants) return scriptVar
  if (!textHasCjk(node.textContent ?? '')) return latinParaFactor(node, scriptVar)
  let declaredMax = 0
  let undeclaredCjk = false
  node.descendants((child) => {
    if (!child.isText) return true
    if (!textHasCjk(child.text ?? '')) return false
    const mark = child.marks.find((m) => m.type.name === 'docTextStyle')
    // empty-EA-theme-slot backfills keep the Word-look face but are not a
    // document font choice: LO cascades such runs to the document's EA default,
    // so they count as undeclared here (the doc-level var carries that factor).
    // Latin-named faces likewise don't drive CJK line height — an ascii-only
    // "Times New Roman" run still renders its CJK via the inherited EA font.
    const family =
      mark?.attrs.eaSlotEmpty === true
        ? null
        : ((mark?.attrs.font ?? mark?.attrs.fontAscii) as string | null | undefined)
    if (family && isCjkFontName(family)) {
      declaredMax = Math.max(declaredMax, cjkDeclaredLineFactor(family) ?? lineHeightFactor(family))
    } else undeclaredCjk = true
    return false
  })
  if (declaredMax <= 0) return scriptVar
  return undeclaredCjk ? `max(${scriptVar}, ${declaredMax})` : String(declaredMax)
}

export type RunFactorRange = { from: number; to: number; style: string }

/**
 * Word sizes every line by the faces actually on it (probe 2026-09-06: a
 * Latin-only line inside a Malgun Gothic paragraph is the Calibri line, and
 * KR/Latin neighbours sum to one line of each). A paragraph mixing CJK and
 * Latin ink therefore lays its strut at the Latin base and lifts only its CJK
 * stretches (inline decorations); Chromium's line box is the max of the inline
 * boxes on the line, so a line grows only when a CJK stretch lands on it.
 * Pure-CJK paragraphs keep the paragraph-level factor. exact lines never lift.
 */
export function perLineFactors(node: PmNode): { strut: string; runs: RunFactorRange[] } | null {
  const text = node.textContent
  if (node.attrs.lineRule === 'exact' || !textHasCjk(text) || !textHasLatinInk(text)) return null
  const scriptVar = paraLineFactorCss(text)
  const lh = cssLineHeight(
    (node.attrs.lineRule as 'auto' | 'atLeast' | 'exact' | null) ?? undefined,
    node.attrs.lineRawTwips != null ? Number(node.attrs.lineRawTwips) : undefined,
    node.attrs.lineSpacing ? Number(node.attrs.lineSpacing) : undefined,
  )
  const runs: RunFactorRange[] = []
  let offset = 0
  node.forEach((child) => {
    if (child.isText && child.text) {
      const mark = child.marks.find((m) => m.type.name === 'docTextStyle')
      const family =
        mark?.attrs.eaSlotEmpty === true
          ? null
          : ((mark?.attrs.font ?? mark?.attrs.fontAscii) as string | null | undefined)
      const factor =
        family && isCjkFontName(family)
          ? String(cjkDeclaredLineFactor(family) ?? lineHeightFactor(family))
          : scriptVar
      const style = `--doc-line-factor:${factor}${lh ? `;line-height:${lh}` : ''}`
      for (const r of cjkScriptRanges(child.text)) {
        runs.push({ from: offset + r.from, to: offset + r.to, style })
      }
    }
    offset += child.nodeSize
  })
  return { strut: latinParaFactor(node, 'var(--doc-line-factor-latin,1.2)', true), runs }
}

/**
 * Paragraph FORMATTING attrs that survive the clipboard HTML round-trip
 * (renderHTML emits them as data-para JSON; parseHTML restores them), typed so
 * a crafted/corrupt payload can't smuggle wrong-typed values into the model.
 * Identity/anchor attrs stay out on purpose: a pasted paragraph is NEW content,
 * so docxIndex (save patch anchor), bookmarks, comment endpoints, sdtShell and
 * revision metadata must not be duplicated by copy/paste.
 */
const CLIPBOARD_PARA_ATTR_TYPES: Record<string, 'string' | 'number' | 'boolean'> = {
  styleId: 'string',
  align: 'string',
  lineSpacing: 'number',
  lineRule: 'string',
  lineRawTwips: 'number',
  snapToGrid: 'boolean',
  indentLeft: 'number',
  indentRight: 'number',
  indentFirstLine: 'number',
  spaceBefore: 'number',
  spaceAfter: 'number',
  spaceBeforeAuto: 'boolean',
  spaceAfterAuto: 'boolean',
  contextualSpacing: 'boolean',
  keepNext: 'boolean',
  keepLines: 'boolean',
  widowControl: 'boolean',
  suppressLineNumbers: 'boolean',
  pageBreakBefore: 'boolean',
  bidi: 'boolean',
  bidiInferred: 'boolean',
  autoSpace: 'boolean',
  wordWrap: 'boolean',
  overflowPunct: 'boolean',
  eaLang: 'string',
  shadingFill: 'string',
  shadingDisplay: 'string',
  shadingClear: 'boolean',
  borderReset: 'string',
  emptyRunSize: 'number',
  emptyRunFont: 'string',
  markSize: 'number',
  borders: 'string',
  borderLines: 'string',
  outlineOnly: 'boolean',
  tabStops: 'string',
  dropCap: 'string',
  frame: 'string',
  textDirection: 'string',
  // docListItem identity (paragraphs never set them; ProseMirror drops attrs
  // unknown to the parsing node type). numId stays out: a pasted copy pointing
  // at another document's numbering table would dangle.
  kind: 'string',
  ilvl: 'number',
  outlineLevel: 'number',
}

/** data-para payload for a block node, or null when everything is at defaults */
function clipboardParaPayload(attrs: Record<string, unknown>): string | null {
  const clip: Record<string, unknown> = {}
  for (const key of Object.keys(CLIPBOARD_PARA_ATTR_TYPES)) {
    const v = attrs[key]
    if (v == null) continue
    // false IS meaningful for snapToGrid/autoSpace (explicit opt-out); for the
    // false-by-default flags it's just the default and stays out of the payload
    if (v === false && (key === 'pageBreakBefore' || key === 'bidi' || key === 'bidiInferred')) {
      continue
    }
    clip[key] = v
  }
  return Object.keys(clip).length > 0 ? JSON.stringify(clip) : null
}

/** Inverse of clipboardParaPayload for parseHTML getAttrs: restores only
 *  whitelisted keys whose runtime type matches, null when absent/malformed. HTML of
 *  another program gives its alignment. */
export function clipboardParaAttrs(el: HTMLElement): Record<string, unknown> | null {
  const raw = el.getAttribute?.('data-para')
  if (!raw) {
    const align = (el.style.textAlign || (el.getAttribute('align') ?? '')).toLowerCase()
    return ['center', 'right', 'justify'].includes(align) ? { align } : null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null
  const attrs: Record<string, unknown> = {}
  for (const [key, type] of Object.entries(CLIPBOARD_PARA_ATTR_TYPES)) {
    const v = (parsed as Record<string, unknown>)[key]
    if (typeof v !== type) continue
    if (type === 'number' && !Number.isFinite(v)) continue
    // shading colours reach inline styles: hex only
    if ((key === 'shadingFill' || key === 'shadingDisplay') && !hexColor(v)) continue
    attrs[key] = v
  }
  return Object.keys(attrs).length > 0 ? attrs : null
}

type Decls = { styles: string[]; classes: string[] }

/** a paragraph's own line height and snapping to the grid, from its attributes */
export function lineDecls(attrs: Record<string, unknown>): Decls {
  const styles: string[] = []
  const classes: string[] = []
  const lineRule = (attrs.lineRule as 'auto' | 'atLeast' | 'exact' | null) ?? undefined
  const lineRawTwips = attrs.lineRawTwips != null ? Number(attrs.lineRawTwips) : undefined
  const lineSpacing = attrs.lineSpacing ? Number(attrs.lineSpacing) : undefined
  const lh = cssLineHeight(lineRule, lineRawTwips, lineSpacing)
  if (lh) styles.push(`line-height:${lh}`)
  const lhCap = cssExactLineCap(lineRule, lineRawTwips)
  if (lhCap) styles.push(`--doc-lh-cap:${lhCap}`)
  const leadTop = cssLeadTop(lineRule, lineRawTwips, lineSpacing)
  if (leadTop) styles.push(`--doc-lead-top:${leadTop}`)
  // grid-doc span snapping (doc-style-css): fixed-height lines opt out (atLeast
  // never snaps, including the line="0" opt-out form), multiples scale
  if ((lineRule === 'exact' && lineRawTwips) || lineRule === 'atLeast') {
    classes.push('doc-lh-fixed')
  } else {
    const mult =
      lineSpacing ?? (lineRule === 'auto' && lineRawTwips ? lineRawTwips / 240 : undefined)
    // explicit single (mult 1) still overrides an inherited style/doc multiple
    if (mult) styles.push(`--doc-line-mult:${mult}`)
  }
  // w:snapToGrid=0: opt this paragraph out of docGrid line snapping (the
  // round(up) expressions read the pitch var, so a local ~0 disables them;
  // .doc-nosnap re-declares --doc-line-max as natural x mult on the paragraph
  // AND its spans — an inline var would not reach spans, which .doc-page *
  // re-declares per element)
  if (attrs.snapToGrid === false) {
    styles.push('--doc-grid-pitch:0.0001px')
    classes.push('doc-nosnap')
  }
  return { styles, classes }
}

/** the paragraph's own space before, in pt: Word places its anchored pictures from above it */
export function ownSpaceBeforePt(attrs: Record<string, unknown>): number {
  return attrs.spaceBeforeAuto ? WORD_AUTO_SPACING_PT : Number(attrs.spaceBefore ?? 0) / 20
}

/** a paragraph's own space before and after */
export function spaceDecls(attrs: Record<string, unknown>): Decls {
  const styles: string[] = []
  const classes: string[] = []
  // explicit 0 must still emit (w:after="0" overrides the style/docDefaults margin)
  // autospacing replaces the literal with Word's HTML auto value (14pt, measured);
  // the sp-auto-* classes let CSS collapse it to 0 between two list items (Word)
  if (attrs.spaceBeforeAuto) {
    styles.push(`margin-top:${cssGridSpacingPt(WORD_AUTO_SPACING_PT)}`)
    classes.push('sp-auto-b')
  } else if (attrs.spaceBefore != null)
    styles.push(`margin-top:${cssGridSpacingPt(Number(attrs.spaceBefore) / 20)}`)
  if (attrs.spaceAfterAuto) {
    styles.push(`margin-bottom:${cssGridSpacingPt(WORD_AUTO_SPACING_PT)}`)
    classes.push('sp-auto-a')
  } else if (attrs.spaceAfter != null)
    styles.push(`margin-bottom:${cssGridSpacingPt(Number(attrs.spaceAfter) / 20)}`)
  // direct w:contextualSpacing: same-style adjacency suppression / explicit opt-out
  // (the style-level rules live in doc-style-css and honor these classes)
  if (attrs.contextualSpacing === true) classes.push('ctx-sp')
  else if (attrs.contextualSpacing === false) classes.push('ctx-sp-off')
  return { styles, classes }
}

/**
 * Word orders a run without w:rtl left-to-right even inside a w:bidi paragraph
 * (probe 2026-09-16: "arabic (LATIN)" keeps the Latin on the right, a leading
 * bullet glyph stays at the left edge). The paragraph keeps its RTL start side
 * and mirrored indents; only the text is isolated as one LTR item when no run
 * is an RTL run. Runs marked rtl (or inheriting it) keep the browser's RTL base.
 */
export function paraContentSpec(node: PmNode): DOMOutputSpec | 0 {
  if (!(node.attrs.bidi || node.attrs.bidiInferred) || !node.textContent) return 0
  let rtlRun = false
  node.descendants((child) => {
    if (child.isText && child.marks.some((m) => m.attrs.cs === true || m.attrs.rtl === true)) {
      rtlRun = true
    }
    return !rtlRun
  })
  return rtlRun ? 0 : ['span', { class: 'doc-ltr-runs' }, 0]
}

export function blockAttrs(
  node: {
    attrs: Record<string, unknown>
    textContent?: string
    childCount?: number
    descendants?: PmNode['descendants']
  },
  {
    includeIndent = true,
    listGeometry = false,
  }: { includeIndent?: boolean; listGeometry?: boolean } = {},
): Record<string, string> {
  const attrs: Record<string, string> = {}
  if (node.attrs.docxIndex !== null) attrs['data-idx'] = String(node.attrs.docxIndex)
  // paragraph formatting round-trips the clipboard through this attribute:
  // the CSS below renders it, but nothing parses that CSS back (r117)
  const clip = clipboardParaPayload(node.attrs)
  if (clip) attrs['data-para'] = clip
  // per-document style CSS (generated from styles.xml) targets this attribute
  if (node.attrs.styleId) attrs['data-style'] = String(node.attrs.styleId)
  // bookmark jump targets ([data-bookmarks~="name"]; names cannot contain spaces)
  if (Array.isArray(node.attrs.bookmarks) && node.attrs.bookmarks.length > 0) {
    attrs['data-bookmarks'] = (node.attrs.bookmarks as string[]).join(' ')
  }
  const classes: string[] = []
  if (node.attrs.aiChanged) classes.push('ai-changed')
  // textless paragraph: table-cell CSS shrinks these to the Latin line height
  // (an empty cell inheriting the CJK factor would out-grow the content cells)
  if (!node.textContent) classes.push('doc-p-empty')
  if (node.attrs.pageBreakBefore) {
    classes.push('page-break-before')
    attrs['data-page-break-label'] = t('editorPageBreak')
  }
  if (classes.length > 0) attrs['class'] = classes.join(' ')
  const styles: string[] = []
  if (node.attrs.bidi || node.attrs.bidiInferred) {
    styles.push('direction:rtl', 'unicode-bidi:isolate')
  } else {
    // explicit: paragraph direction is its own w:bidi only — a bidiVisual
    // table's dir="rtl" mirrors column order but must not reorder cell text
    styles.push('direction:ltr')
  }
  // explicit autoSpaceDE/DN off also disables the browser's native 1/8em gap
  if (node.attrs.autoSpace === false) styles.push('text-autospace:no-autospace')
  if (node.attrs.align) styles.push(textAlignDecl(String(node.attrs.align)))
  // the line-height factor follows paragraph content (approximating Word's max-of-inline-fonts
  // line height): CJK paragraphs get the CJK factor, pure-Western ones the document's
  // font-aware Latin factor (doc-style-css sets --doc-line-factor-latin per body font).
  // Runs that DECLARE a font override the script guess with that font's factor
  // (LO probe: line height follows the requested face's metrics even when CJK
  // glyphs fall through to another font — EA "Times New Roman" lays at 1.15em);
  // the paragraph takes the max over its CJK runs, like Word's tallest-run rule.
  const spaceOnly = isSpaceOnlyParagraph(node)
  if (node.textContent && !spaceOnly) {
    // Word breaks Korean at spaces (UAX#14 default would break between syllables);
    // scoped to Hangul-bearing paragraphs so CJ text keeps per-char breaking.
    // overflow-wrap keeps the sim's overlong-word hard-break fallback.
    if (textHasHangul(node.textContent) && node.attrs.wordWrap !== false) {
      styles.push('word-break:keep-all', 'overflow-wrap:anywhere')
    }
    styles.push(`--doc-line-factor:${paraLineFactor(node)}`)
    const fam = paraDeclaredFontFamily(node)
    if (fam) styles.push(`font-family:${fam}`)
    else {
      const cls = eaStrutClass(node)
      if (cls) classes.push(cls)
    }
    // Word's line strut follows run sizes; without this the paragraph inherits the
    // body size (often larger than table-cell runs) and every line box inflates.
    // Mixed sizes shrink-only, a uniform run size sizes every line (strutFontCss)
    const strut = explicitStrutHalfPoints(node)
    if (strut) styles.push(...strutFontCss(strut))
  } else {
    // Word sizes an empty line by the paragraph mark / empty run, both directions
    if (node.attrs.emptyRunSize) styles.push(`font-size:${Number(node.attrs.emptyRunSize) / 2}pt`)
    // the mark face sizes the empty line, CJK included (empty-line probe
    // 2026-08-25: SimSun 1.30 / DengXian 1.36 / Malgun 1.74 / Calibri 1.24 —
    // each face's own text factor; the earlier Western-only scoping starved
    // CJK marks down to the document factor and doubled their grid rows)
    const fam = node.attrs.emptyRunFont ? String(node.attrs.emptyRunFont) : null
    if (fam) {
      styles.push(`--doc-line-factor:${lineHeightFactor(fam)}`, `font-family:${cssFontFamily(fam)}`)
    } else if (!node.childCount || spaceOnly) {
      // a mark without its own w:rFonts lays the line with the inherited ascii
      // face (Word probe 2026-09-05), not the document's CJK root factor
      styles.push('--doc-line-factor:var(--doc-line-factor-latin,1.2)')
    }
  }
  const add = (more: Decls) => {
    styles.push(...more.styles)
    classes.push(...more.classes)
  }
  add(lineDecls(node.attrs))
  // w:hideMark cell: its last mark does not size the row (docs-word-fidelity.md, 9)
  // a rule alone there gets no text line either (styles.css .doc-mark-hidden)
  if (node.attrs.markHidden && (!node.textContent || spaceOnly)) {
    styles.push('line-height:0')
    classes.push('doc-mark-hidden')
    attrs['class'] = classes.join(' ')
  }
  // list items already indent via padding; a margin would double-shift them.
  // listGeometry: drive list geometry with w:ind (--li-left text indent, --li-hang the hanging
  // area i.e. the number-marker width); negative text-indent is expressed by the marker box, no longer emitted directly
  // Logical (inline-start/end) margins: identical to left/right in LTR, and in bidi
  // paragraphs they mirror, matching Word's quirk that w:ind left/right swap sides.
  // explicit 0 still emits: it beats the style indent, the 0.55in list default
  // and the numbering level (Word merges w:ind per attribute, direct value first)
  if (includeIndent && node.attrs.indentLeft != null) {
    styles.push(...startIndentDecls(Number(node.attrs.indentLeft) / 20))
  } else if (listGeometry && node.attrs.indentLeft != null) {
    const left = Number(node.attrs.indentLeft) / 20
    // padding cannot go negative: a negative start indent moves the box instead
    if (left < 0) styles.push(`margin-inline-start:${left}pt`, '--li-left:0pt')
    else styles.push(`--li-left:${left}pt`)
  }
  if (node.attrs.indentRight != null)
    styles.push(...endIndentDecls(Number(node.attrs.indentRight) / 20))
  if (node.attrs.indentFirstLine != null) {
    const firstLine = Number(node.attrs.indentFirstLine)
    if (listGeometry && firstLine < 0) styles.push(`--li-hang:${-firstLine / 20}pt`)
    else if (!listGeometry || firstLine > 0) styles.push(...firstLineDecls(firstLine / 20))
  }
  add(spaceDecls(node.attrs))
  if (classes.length > 0) attrs['class'] = classes.join(' ')
  const shdBg = hexColor(node.attrs.shadingDisplay ?? node.attrs.shadingFill)
  // authored colors stay the declaration; the --dk-* twins feed the dark page (dark-page.ts)
  if (shdBg) styles.push(`background-color:#${shdBg}`, dkBackground(`#${shdBg}`))
  else if (node.attrs.shadingClear) styles.push('background-color:transparent')
  const ink = fillInk(shdBg)
  if (ink) attrs['data-ink'] = ink
  const rtl = !!(node.attrs.bidi || node.attrs.bidiInferred)
  const sideLine = (side: 'left' | 'right', line: { spacePt?: number } | null, css?: string) =>
    // a list's own geometry keeps the lines inside the text's room
    listGeometry
      ? []
      : sideLineDecls((side === 'left') !== rtl ? 'l' : 'r', line, css ? parseFloat(css) : 0)
  if (node.attrs.borders) {
    const borders = String(node.attrs.borders)
    let borderLines: Partial<Record<string, { color?: string; szPt?: number; spacePt?: number }>> =
      {}
    if (node.attrs.borderLines) {
      try {
        borderLines = JSON.parse(String(node.attrs.borderLines))
      } catch {
        /* malformed attr: fall back to legacy line */
      }
    }
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      const key = DK_SIDE[side]
      if (!borders.includes(key)) continue
      const line = paraBorderCss(borderLines[key])
      styles.push(`border-${side}:${line}`, dkBorder(key, line))
      if (side === 'left' || side === 'right')
        styles.push(...sideLine(side, borderLines[key] ?? {}, line))
    }
    const padding = paraBorderPadding(borders, borderLines)
    // list items indent through padding-inline-start; a border must not replace it
    if (listGeometry) {
      delete padding.paddingLeft
      delete padding.paddingRight
    }
    styles.push(...paraBorderPaddingDecls(padding))
  }
  if (node.attrs.borderReset) {
    for (const side of ['top', 'bottom', 'left', 'right'] as const) {
      if (!String(node.attrs.borderReset).includes(DK_SIDE[side])) continue
      styles.push(`border-${side}:none`)
      // list items indent through padding-inline-start, so their reset l/r sides keep it
      if (!listGeometry || side === 'top' || side === 'bottom') styles.push(`padding-${side}:0`)
      if (side === 'left' || side === 'right') styles.push(...sideLine(side, null))
    }
  }
  if (!listGeometry && !node.attrs.frame && (shdBg || node.attrs.borders))
    styles.push(...paraBoxDecls())
  if (node.attrs.tabStops) {
    // Tab advances are measured by TabStopExtension; bar stops only paint a rule.
    attrs['data-tab-stops'] = String(node.attrs.tabStops)
    try {
      const bars = (JSON.parse(String(node.attrs.tabStops)) as TabStop[]).filter(
        (stop) => stop.val === 'bar',
      )
      if (bars.length) {
        const left = Number(node.attrs.indentLeft ?? 0)
        styles.push(
          `background-image:${bars.map(() => 'linear-gradient(currentColor,currentColor)').join(',')}`,
          `background-position:${bars
            .map((stop) =>
              listGeometry
                ? `calc(${stop.pos / 20}pt - var(--li-left,0pt)) 0`
                : `${(stop.pos - left) / 20}pt 0`,
            )
            .join(',')}`,
          'background-size:0.5pt 100%',
          'background-repeat:no-repeat',
          'background-origin:content-box',
        )
      }
    } catch {
      /* ignore malformed tab-stop attrs */
    }
  }
  if (node.attrs.dropCap) {
    attrs['data-drop-cap'] = String(node.attrs.dropCap)
  }
  if (node.attrs.frame) {
    try {
      const frame = JSON.parse(String(node.attrs.frame)) as ParaFrame
      if (frame) {
        const dir = node.attrs.textDirection as TextFlowDirection | null
        const fc = paraFrameCss(frame, dir, /[lr]/.test(String(node.attrs.borders ?? '')))
        attrs['class'] = [attrs['class'], ...fc.classes].filter(Boolean).join(' ')
        styles.push(...fc.styles)
        Object.assign(attrs, fc.data)
      }
    } catch {
      /* ignore malformed */
    }
  }
  if (node.attrs.sdtShell) {
    attrs['data-sdt'] = 'true'
  }
  if (node.attrs.pPrChange) {
    attrs['data-ppr-change'] = 'true'
  }
  if (styles.length > 0) attrs['style'] = styles.join(';')
  return attrs
}

export type DomSpec = [string, Record<string, string>, ...unknown[]]
