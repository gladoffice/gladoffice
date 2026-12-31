// SPDX-License-Identifier: Apache-2.0
// A read line's words with their boxes (docs/spec/native-compute.md, OCR with the large model).
import type { OcrWord } from '../index'
import type { Region } from './regions'

/** the height every line is straightened to, the recognisers' own */
export const LINE_HEIGHT = 48
/** two characters whose middles are further apart have a gap between them, in any script */
const WIDE_GAP = 1.9 * LINE_HEIGHT

interface Char {
  text: string
  /** its middle along the line, in the straightened line's pixels */
  x: number
  confidence: number
}

export type LineWord = Omit<OcrWord, 'block' | 'line'>

/**
 * The characters of a line from each step's best one (0: none) and its probability; a
 * character held over several steps is one, in their middle.
 */
export function charsOf(
  best: ArrayLike<number>,
  probability: ArrayLike<number>,
  characters: readonly string[],
  stepWidth: number,
): Char[] {
  const chars: Char[] = []
  for (let from = 0; from < best.length;) {
    let to = from + 1
    let confidence = probability[from]!
    while (to < best.length && best[to] === best[from])
      confidence = Math.max(confidence, probability[to++]!)
    if (best[from])
      chars.push({
        // the recognisers' last character is the space
        text: characters[best[from]! - 1] ?? ' ',
        x: ((from + to) / 2) * stepWidth,
        confidence: confidence * 100,
      })
    from = to
  }
  return chars
}

/** which columns and rows of a straightened line (RGB, rows of `stride` pixels) hold ink */
export function inkOf(rgb: Uint8Array, width: number, stride = width) {
  const spread = (across: boolean) => {
    const [n, m] = across ? [width, LINE_HEIGHT] : [LINE_HEIGHT, width]
    return Array.from({ length: n }, (_, i) => {
      let low = 255
      let high = 0
      for (let j = 0; j < m; j++) {
        const value = rgb[(across ? j * stride + i : i * stride + j) * 3 + 1]!
        if (value < low) low = value
        if (value > high) high = value
      }
      return high - low
    })
  }
  const columns = spread(true)
  const rows = spread(false)
  const least = 0.3 * Math.max(...rows)
  return { columns: columns.map((s) => s > least), rows: rows.map((s) => s > least) }
}

/** the longest run of clear columns between `from` and `to`, or their middle twice */
function clearBetween(columns: readonly boolean[], from: number, to: number): [number, number] {
  let best: [number, number] = [(from + to) / 2, (from + to) / 2]
  let length = 0
  let start = Math.ceil(from)
  for (let x = start; x <= Math.floor(to); x++) {
    if (columns[x]) start = x + 1
    else if (x + 1 - start > length) {
      length = x + 1 - start
      best = [start, x + 1]
    }
  }
  return best
}

const ARABIC = /\p{Script=Arabic}/u

/** the recogniser answers Arabic from left to right as it is drawn: letters turn, numbers do not */
const inReadingOrder = (drawn: string) =>
  drawn
    .match(/[a-zA-Z0-9:*./%+-]+|[^a-zA-Z0-9:*./%+-]/gu)!
    .reverse()
    .join('')
    .normalize('NFKC')

/** Words from right to left where the line is Arabic, runs of other words kept. */
function arabicOrder(words: LineWord[]): LineWord[] {
  if (!words.some((w) => ARABIC.test(w.text))) return words
  const out: LineWord[] = []
  let run: LineWord[] = []
  for (const word of words) {
    if (!ARABIC.test(word.text)) {
      run.push(word)
      continue
    }
    out.unshift(...run)
    run = []
    out.unshift({ ...word, text: inReadingOrder(word.text) })
  }
  out.unshift(...run)
  return out
}

/**
 * The words of a line straightened from `region` to `width` pixels, their boxes level around
 * their part of the region.
 */
export function wordsOfLine(
  chars: readonly Char[],
  { columns, rows }: ReturnType<typeof inkOf>,
  { at, along, down }: Region,
  width: number,
): LineWord[] {
  const groups: Char[][] = []
  let open: Char[] | null = null
  for (const char of chars) {
    if (!char.text.trim()) {
      open = null
      continue
    }
    if (open && char.x - open.at(-1)!.x <= WIDE_GAP) open.push(char)
    else groups.push((open = [char]))
  }
  if (!groups.length) return []
  const edge = (index: number, otherwise: number) => (index < 0 ? otherwise : index)
  const top = edge(rows.indexOf(true), 0) / LINE_HEIGHT
  const bottom = edge(rows.lastIndexOf(true), LINE_HEIGHT - 1) / LINE_HEIGHT + 1 / LINE_HEIGHT
  const gaps = groups
    .slice(1)
    .map((group, i) => clearBetween(columns, groups[i]!.at(-1)!.x, group[0]!.x))
  return arabicOrder(
    groups.map((group, i) => {
      const left = i ? gaps[i - 1]![1] : Math.min(edge(columns.indexOf(true), 0), group[0]!.x)
      const right =
        gaps[i]?.[0] ?? Math.max(edge(columns.lastIndexOf(true), width) + 1, group.at(-1)!.x)
      const s = [left / width, Math.min(1, right / width)]
      const xs = s.flatMap((a) => [top, bottom].map((b) => at[0] + a * along[0] + b * down[0]))
      const ys = s.flatMap((a) => [top, bottom].map((b) => at[1] + a * along[1] + b * down[1]))
      return {
        text: group.map((c) => c.text).join(''),
        x0: Math.max(0, Math.min(...xs)),
        y0: Math.max(0, Math.min(...ys)),
        x1: Math.max(...xs),
        y1: Math.max(...ys),
        confidence: group.reduce((sum, c) => sum + c.confidence, 0) / group.length,
      }
    }),
  )
}
