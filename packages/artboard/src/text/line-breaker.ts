// SPDX-License-Identifier: Apache-2.0
// Where a paragraph's lines break when no browser lays it out: the editor's estimate and the CLI
// (docs/spec/agent-editors.md, CJK line breaking).
import type { FontRun } from '../keep/fit'

const CJK =
  '\\u3000-\\u30ff\\u3400-\\u4dbf\\u4e00-\\u9fff\\uf900-\\ufaff\\uac00-\\ud7af\\uff00-\\uffef'
/** a CJK character, a word with the spaces after it, or spaces */
const PIECES = new RegExp(`[${CJK}]|[^\\s${CJK}]+\\s*|\\s+`, 'g')
/** the same for a text that breaks between words only */
const WORDS = /\S+\s*|\s+/g

/** may not start a line (closing punctuation, small kana, prolonged sound mark) */
export const NO_LINE_START = new Set([
  ...'、。，．,.)]}）］｝〕〉》」』】〙〗〟’”｠»ゝゞーァィゥェォッャュョヮヵヶぁぃぅぇぉっゃゅょゎゕゖㇰㇱㇲㇳㇴㇵㇶㇷㇸㇹㇺㇻㇼㇽㇾㇿ々〻‐゠–〜～？！?!‼⁇⁈⁉・：；:;…‥',
])
/** may not end a line (opening punctuation) */
export const NO_LINE_END = new Set([...'([{（［｛〔〈《「『【〘〖〝‘“｟«'])

/**
 * The lines of a paragraph at a width, each with its own width without trailing spaces, and the
 * widest one with them. A word goes on across its runs. In a text that keeps its words
 * (`keepsWords`) one wider than the box breaks at its letters, as the browser does. With
 * `hangs`, punctuation stays on its neighbour's line, past the edge: right for reading the
 * lines, too few of them for fitting a box.
 */
export function breakLines(
  runs: FontRun[],
  maxWidth: number,
  advanceOf: (run: FontRun) => (ch: string) => number,
  hangs = false,
): { lines: string[]; widths: number[]; width: number } {
  const advances = runs.flatMap((run) => Array.from(run.text, advanceOf(run)))
  const text = runs.map((run) => run.text).join('')
  const keepWords = !!runs[0]?.keepWords
  const sum = (from: number, to: number) => {
    let width = 0
    for (let i = from; i < to; i++) width += advances[i]!
    return width
  }
  const lines: string[] = []
  const widths: number[] = []
  let line = ''
  let x = 0
  let inkEnd = 0
  let widest = 0
  let at = 0
  const end = () => {
    lines.push(line)
    widths.push(line.trim() ? inkEnd : 0)
    widest = Math.max(widest, x)
    line = ''
    x = 0
  }
  const place = (piece: string) => {
    const inked = at + [...piece.trimEnd()].length
    const next = at + [...piece].length
    const ink = sum(at, inked)
    const glued = hangs && (NO_LINE_START.has([...piece][0]!) || NO_LINE_END.has([...line].at(-1)!))
    if (x > 0 && x + ink > maxWidth + 0.01 && !glued) end()
    if (keepWords && ink > maxWidth + 0.01 && inked > at + 1) {
      for (const letter of piece.match(/\S\s*/gu)!) place(letter)
      return
    }
    line += piece
    if (piece.trim()) inkEnd = x + ink
    x += sum(at, next)
    at = next
  }
  for (const piece of text.match(keepWords ? WORDS : PIECES) ?? []) place(piece)
  end()
  return { lines, widths, width: widest }
}
