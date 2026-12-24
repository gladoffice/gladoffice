// SPDX-License-Identifier: Apache-2.0
// Whether a Photoshop text is all the editor's own to draw (docs/spec/image-editor.md,
// Tools › Text stays editable: Opening). Loaded with the commit.
import type { Font, LayerTextData, ParagraphStyle, TextPath, TextStyle, Warp } from 'ag-psd'
import type { Layer } from '../pixels'
import { WARP_STYLES } from './warp'

type Held = (value: never) => boolean
/** any value: a run has it too (runs.ts), or it says the words and their place, or it does nothing alone */
const any: Held = () => true
/** the editor has no such setting, and draws as this value does */
const as =
  (value: unknown): Held =>
  (given) =>
    JSON.stringify(given) === JSON.stringify(value)
/** a colour that goes into the file again: red, green and blue, opaque */
const rgb: Held = (c: Partial<Record<'r' | 'fr' | 'a', number>>) =>
  (c.r ?? c.fr) !== undefined && (c.a ?? 255) === 255
/** a font's family with no more of a face than bold and italic (psd-text.ts, familyOf) */
const family: Held = ({ name }: Font) =>
  / |^[^-]*$|-(?:regular|roman|bold|italic|oblique|bolditalic|boldoblique)(?:ps)?(?:mt)?$/i.test(
    name,
  )

// no effect on what we draw, or on a horizontal text without hyphenation
const IDLE = {
  baselineDirection: any,
  language: any,
  styleRunAlignment: any,
  fillFirst: any,
  yUnderline: any,
  autoHyphenate: any,
  hyphenatedWordSize: any,
  preHyphen: any,
  postHyphen: any,
  consecutiveHyphens: any,
  zone: any,
}

// What a text is when the editor draws all of it. A setting that is missing here, or has another
// value, is Photoshop's own: these tables never have to know what it does.
const STYLE: Record<keyof TextStyle, Held> = {
  ...IDLE,
  font: family,
  fontSize: any,
  fauxBold: any,
  fauxItalic: any,
  underline: any,
  fillColor: rgb,
  strokeFlag: any,
  strokeColor: rgb,
  outlineWidth: any,
  autoLeading: as(true),
  // what the font size gives, while autoLeading is on
  leading: any,
  horizontalScale: as(1),
  verticalScale: as(1),
  tracking: as(0),
  autoKerning: as(true),
  kerning: as(0),
  baselineShift: as(0),
  fontCaps: as(0),
  fontBaseline: as(0),
  strikethrough: as(false),
  ligatures: as(true),
  dLigatures: as(false),
  tsume: as(0),
  noBreak: as(false),
  fillFlag: as(true),
  characterDirection: as(0),
  hindiNumbers: as(false),
  kashida: as(1),
  diacriticPos: as(2),
}
/** the stroke is the whole text's here, so one of a run alone is not held */
const RUN = { ...STYLE, strokeFlag: as(false) }
const PARAGRAPH: Record<keyof ParagraphStyle, Held> = {
  ...IDLE,
  justification: as('left'),
  firstLineIndent: as(0),
  startIndent: as(0),
  endIndent: as(0),
  spaceBefore: as(0),
  spaceAfter: as(0),
  wordSpacing: as([0.8, 1, 1.33]),
  letterSpacing: as([0, 0, 0]),
  glyphSpacing: as([1, 1, 1]),
  autoLeading: as(1.2),
  leadingType: as(0),
  hanging: as(false),
  burasagari: as(false),
  kinsokuOrder: as(0),
  everyLineComposer: as(false),
}
const TEXT: Partial<Record<keyof LayerTextData, Held>> = {
  text: any,
  transform: any,
  orientation: any,
  index: any,
  top: any,
  left: any,
  bottom: any,
  right: any,
  shapeType: any,
  pointBase: any,
  boxBounds: any,
  bounds: any,
  boundingBox: any,
  // each checked by its own table
  style: any,
  styleRuns: any,
  paragraphStyle: any,
  paragraphStyleRuns: any,
  // how large and where the runs with a fontBaseline or fontCaps are
  superscriptSize: any,
  superscriptPosition: any,
  subscriptSize: any,
  subscriptPosition: any,
  smallCapSize: any,
  antiAlias: (kind: LayerTextData['antiAlias']) => kind !== 'none',
  gridding: as('none'),
  useFractionalGlyphWidths: as(true),
  // ag-psd gives nearly every text one: its frame, and only as type 2 a path it stands on
  textPath: ({ data }: Partial<TextPath>) => data?.type !== 2,
  warp: ({ style = 'none' }: Warp) => style === 'none' || WARP_STYLES.some((s) => s === style),
}

/** whether every setting of `given` is one of `table` with a value it takes */
const all = (given: object | undefined, table: Partial<Record<string, Held>>) =>
  Object.entries(given ?? {}).every(
    ([key, value]) => value === undefined || table[key]?.(value as never),
  )

/** whether a text layer is still the type layer it was opened from and would lose some of it drawn here */
export function psdOnly(layer: Layer): boolean {
  const raw = layer.text && (layer.psdKept?.text as LayerTextData | undefined)
  if (!raw) return false
  const { style, styleRuns = [], paragraphStyle, paragraphStyleRuns = [] } = raw
  // Latin letters in a vertical text stand or lie by it
  const lies = (s?: TextStyle) =>
    raw.orientation === 'vertical' && (s?.baselineDirection ?? 2) !== 2
  return !(
    ![style, ...styleRuns.map((r) => r.style)].some(lies) &&
    all(raw, TEXT) &&
    all(style, STYLE) &&
    styleRuns.every((r) => all(r.style, RUN)) &&
    all(paragraphStyle, PARAGRAPH) &&
    paragraphStyleRuns.every((r) => all(r.style, PARAGRAPH))
  )
}
