// SPDX-License-Identifier: Apache-2.0
import { drawnWidth } from '@gladoffice/fonts/drawn-width'

// scripts written without spaces between words; browsers wrap them between dictionary words
const NO_SPACE_SCRIPTS = /[\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
// as diagram-core's text-size.ts takes them, which makes a diagram's boxes
const NARROW = /[\s.,:;'!|ijltfr()[\]]/
const WORDS = new Intl.Segmenter('und', { granularity: 'word' })

// crude overflow check: per-script width estimate (CJK glyphs are full-width,
// Arabic is cursive-compact; latin is ~0.62em at the normal width, a narrow letter less). Text wraps inside its box, so
// what cannot fit is a word wider than the box, or more wrapped lines than its height.
export function checkOverflow(el, runs, where, cat) {
  const widthOf = (run) =>
    drawnWidth(
      cat.FONT_AXES?.get(run.fontFamily ?? el.fontFamily)?.wdth,
      run.fontStretch ?? el.fontStretch,
    )
  // the widest run's, for the whole text
  const width = Math.max(...(runs.length ? runs : [el]).map(widthOf))
  const latin = (0.62 * width) / 100
  const lineWidth = (line) => {
    let w = 0
    for (const ch of line) {
      if (/[぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]/.test(ch)) w += 1.0
      else if (/[؀-ۿ]/.test(ch)) w += 0.5
      else w += NARROW.test(ch) ? latin * 0.6 : latin
    }
    return w * el.fontSize * (1 + (el.letterSpacing || 0))
  }
  const lines = String(el.text).split('\n')
  // CJK breaks between any two characters; Thai, Lao, Khmer and Burmese between
  // dictionary words (written without spaces); other scripts between words
  const words = lines
    .flatMap((line) => line.split(/[\s぀-ヿ㐀-䶿一-鿿豈-﫿가-힯]+/))
    .flatMap((word) =>
      NO_SPACE_SCRIPTS.test(word) ? Array.from(WORDS.segment(word), (s) => s.segment) : [word],
    )
  const widestWord = Math.max(0, ...words.map(lineWidth))
  if (widestWord > el.width * 1.45)
    cat.warnings.push({
      code: 'layout',
      message: `${where}: a word is wider than its box (est ${Math.round(widestWord)}px vs ${el.width}px wide)`,
    })
  const wrapped = lines.reduce(
    // a single wide figure has nowhere to break
    (sum, line) =>
      sum + Math.max(1, Math.min([...line].length, Math.ceil(lineWidth(line) / el.width))),
    0,
  )
  const estHeight = wrapped * el.fontSize * (el.lineHeight || 1.2)
  // an auto-height box grows to its text, as does a text that hugs its lines in auto
  // layout (the layout engine measures it); tools/render.mjs measures where it ends
  if (el.autoHeight === false && el.layout?.height !== 'hug' && estHeight > el.height * 1.45)
    cat.warnings.push({
      code: 'layout',
      message: `${where}: text likely overflows its box (est ${wrapped} lines, ${Math.round(estHeight)}px vs ${el.height}px tall)`,
    })
}
