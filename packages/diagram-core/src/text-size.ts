// SPDX-License-Identifier: Apache-2.0
// The room a node's text takes, in ems, estimated: the core has no DOM to measure with
// (docs/spec/diagrams.md, Layouts). A little wide on purpose: a box may be roomy, never tight.

const LINE = 1.25
const WIDE =
  /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60\u{1f300}-\u{1faff}\u{20000}-\u{3fffd}]/u
const TOKENS = new RegExp(`\\s+|${WIDE.source}|[^\\s]`, 'gu')

function advance(ch: string): number {
  if (WIDE.test(ch)) return 1
  if (/\p{M}/u.test(ch)) return 0
  if (/[\p{Lu}mw@%&—…]/u.test(ch)) return 0.72
  if (/[\s.,:;'!|ijltfr()[\]]/.test(ch)) return 0.36
  return 0.58
}

/** words, spaces and single wide characters with their widths: where a line may break */
function tokens(line: string): { space: boolean; width: number }[] {
  const out: { space: boolean; width: number; open: boolean }[] = []
  for (const [ch] of line.matchAll(TOKENS)) {
    const space = /^\s/.test(ch)
    const wide = !space && WIDE.test(ch)
    const width = [...ch].reduce((w, c) => w + advance(c), 0)
    const last = out.at(-1)
    if (last?.open && !space && !wide) last.width += width
    else out.push({ space, width, open: !space && !wide })
  }
  return out
}

/** the size of `text` in a column at most `most` ems wide, wider for a very long text */
export function textSize(text: string, most: number): { width: number; height: number } {
  const paragraphs = text.split('\n').map(tokens)
  const all = paragraphs.flat().reduce((w, t) => w + t.width, 0)
  const max = Math.max(most, Math.min(most * 3, Math.sqrt(all * LINE * 2.5)))
  let lines = 0
  let widest = 0
  for (const words of paragraphs) {
    let at = 0
    lines++
    for (const { space, width } of words) {
      if (at && !space && at + width > max) {
        lines++
        at = 0
      }
      // a word longer than the column is broken where the column ends
      if (width > max) lines += Math.ceil(width / max) - 1
      if (!space || at) at += width
      widest = Math.max(widest, Math.min(max, at))
    }
  }
  // real fonts differ from the estimate: without some slack a word drops to a line of its own
  return { width: widest * 1.04 + 0.4, height: lines * LINE }
}

/** whether the first letter with a direction runs from right to left */
export function startsRightToLeft(texts: readonly string[]): boolean {
  for (const text of texts) {
    const letter = /\p{L}/u.exec(text)?.[0]
    if (letter) return /[\u0590-\u08ff\ufb1d-\ufdff\ufe70-\ufefc]/.test(letter)
  }
  return false
}
