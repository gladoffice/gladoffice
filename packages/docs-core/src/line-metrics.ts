// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
/**
 * F1 line-box metrics engine
 *
 * Pure functions — input (paragraph text + run font/size + available width +
 * line-height rule + docGrid grid), output (line count + per-line heights + total block height).
 *
 * Design aligned with packages/pptx-render/src/metrics.ts (dual track: precise
 * opentype / heuristic fallback). F1 runs on heuristics first with the interface
 * ready, so we can switch seamlessly to OpentypeMetrics once font files load.
 *
 * Line-breaking rules:
 *   - Latin text breaks greedily by word (breakable at whitespace)
 *   - CJK breaks per character (Unicode CJK ranges)
 *   - Mixed text splits by Unicode segments (same logic as text-layout.ts, simplified port)
 *
 * Line-height semantics (Word's three modes):
 *   - auto    = multiple spacing; single = font natural line height (ascent+descent+lineGap)
 *   - atLeast = max(font natural line height, specified value (twips))
 *   - exact   = fixed value (twips), does not grow with the font
 *
 * docGrid:
 *   - with type='lines' or 'linesAndChars', each line height rounds up to a linePitch multiple
 *   - space-before/space-after keep their face value (Word does not grid-snap them)
 */

export {
  monospaceAdvanceEm,
  HeuristicMetrics,
  CanvasMetrics,
  canvasMetrics,
  setEmbeddedLineMetrics,
  SIMSUN_LINE_FACTOR,
  lineHeightFactor,
  symbolBulletLinePt,
  NOTO_HAN_REGIONAL_RE,
  cjkDeclaredLineFactor,
  SIMSUN_GAP_CHAR_RE,
  SIMSUN_GAP_LINE_FACTOR,
  simsunGapLineFactor,
  OpentypeMetrics,
  snapLineToPitch,
  computeLineHeight,
} from './line-metrics/font-metrics'
export type {
  RunStyle,
  FontMetrics,
  FontMetricsProvider,
  OpentypeFontLike,
} from './line-metrics/font-metrics'
export {
  BUNDLED_FONTS,
  isBundledFont,
  isFontAvailable,
  noteEmbeddedFontsChanged,
  fontChainMetricsPct,
  chainFontsLoaded,
  setDocFontTable,
  krBatangAltNamed,
  krNameLineFactor,
  krSansVariantSubstituted,
  bizUdSubstituted,
  hgSubstituted,
} from './line-metrics/font-availability'
export {
  cssFontName,
  wordMetricAliasFace,
  hasCalibratedAlias,
  hostedFontFallback,
  cssFontFamily,
  docLatinChainCss,
  cssDualFontFamily,
  cssEaOnlyFontFamily,
  eaStrutFaceName,
  cssRunFontFamily,
  textHasComplexScript,
  charScaleEm,
  wordKerns,
  fontKerningCss,
  runLetterSpacingCss,
  cssCsFontFamily,
} from './line-metrics/css-font-family'
export {
  textHasCjk,
  textHasHangul,
  textHasLatinInk,
  cjkScriptRanges,
  paraLineFactorCss,
  latinRunsFactor,
  runsLineFactor,
  krLineFactor,
  isKoreanFontName,
  cssGridLineExpr,
  cssGridObjectPadExpr,
  cssGridLineMaxExpr,
  cssSimsunGapLineExpr,
  cssGridLineBase,
  strutFontCss,
  cssGridSpacingPt,
  WORD_AUTO_SPACING_PT,
  SPACE_ONLY_RE,
  cssExactLineCap,
  cssLineHeight,
  cssLeadTop,
  cssAutoLineMult,
  autoLineMultOf,
  snapSpacingToGrid,
} from './line-metrics/line-css'
export {
  isCjk,
  needsAutospacePad,
  autospacePadBetween,
  codePointLengthAt,
  autospaceBoundaries,
  hangulSpaceOffsets,
  isChromiumCjkSymbol,
  justifySymbolRanges,
} from './line-metrics/autospace'
export {
  isCjkFontName,
  simulateLines,
  maxWordWidthPx,
  computeLineMetrics,
} from './line-metrics/simulate'
export type {
  LineMetricsInput,
  LineMetricsResult,
  LineBox,
  LineMetricsResultEx,
} from './line-metrics/simulate'
export {
  FOOTNOTE_SEPARATOR_H,
  hfHeaderGeom,
  estimateHfHeight,
  resolveNoteStyle,
  noteRunStyle,
  estimateFootnoteHeight,
  noteLineHeightPx,
  noteSeparatorPx,
  footnoteLineHeightPx,
} from './line-metrics/notes-hf'
export type { NoteStyleOpts, NoteRunMetrics } from './line-metrics/notes-hf'
