// SPDX-License-Identifier: Apache-2.0
import { opensGroup } from './arrange-tempo'
import type { Bar } from './model'

/**
 * The bars of a section in play order, repeats, voltas and D.C./D.S. written out
 * (docs/spec/music/score-model.md, Repeats): the written index and the pass of the
 * innermost repeat, from 1.
 */
export function playOrder(bars: Bar[]): { index: number; pass: number }[] {
  const out: { index: number; pass: number }[] = []
  /** the last ending of the volta group bar `i` is in */
  const lastEnding = (i: number) => {
    let [from, to] = [i, i]
    while (!opensGroup(bars, from) && bars[from - 1]?.ending) from--
    while (bars[to + 1]?.ending && !opensGroup(bars, to + 1)) to++
    return Math.max(...bars.slice(from, to + 1).flatMap((b) => b.ending!))
  }
  /** innermost last; `voltas`: this pass has reached the repeat's volta group */
  const open: { start: number; pass: number; voltas: boolean }[] = []
  /** where a repeat end with no open start goes back to */
  let floor = 0
  let jumped = false
  /** after the D.C. or D.S.: repeats are not taken, voltas play their last ending */
  let navigated = false
  for (let i = 0; i < bars.length && out.length < 100_000;) {
    const bar = bars[i]!
    if (navigated) {
      const pass = bar.ending ? lastEnding(i) : 1
      if (bar.ending && !bar.ending.includes(pass)) {
        i++
        continue
      }
      out.push({ index: i, pass })
      if (bar.fine) break
      const coda = bar.toCoda ? bars.findIndex((b, k) => k > i && b.coda) : -1
      i = coda > i ? coda : i + 1
      continue
    }
    const starts = bar.repeatStart && !jumped
    jumped = false
    const top = open.at(-1)
    // the bar after a repeat's volta group ends that repeat: no ending, the next group's
    // first ending, or a repeat start
    const nextGroup = opensGroup(bars, i)
    if (top?.voltas && (!bar.ending || nextGroup || starts)) {
      open.pop()
      if (!open.length) floor = i
    }
    // a last volta that starts the next repeat plays as that volta (Wedding March, bar 18)
    const voltaPass = starts && bar.ending && top?.voltas && !nextGroup ? top.pass : undefined
    if (starts) open.push({ start: i, pass: 1, voltas: false })
    else if (bar.ending && !bar.repeatStart && open.length) open.at(-1)!.voltas = true
    const pass = voltaPass ?? open.at(-1)?.pass ?? 1
    // back at its start, the bar's ending is not a volta of the repeat it opens
    const back = bar.repeatStart && !starts
    if (bar.ending && !back && !bar.ending.includes(pass)) {
      i++
      continue
    }
    out.push({ index: i, pass })
    if (bar.repeatEnd !== undefined) {
      if (!open.length) open.push({ start: floor, pass: 1, voltas: false })
      const ended = open.at(-1)!
      if (ended.pass < bar.repeatEnd) {
        ended.pass++
        ended.voltas = false
        i = ended.start
        jumped = true
        continue
      }
      open.pop()
      if (!open.length) floor = i + 1
    }
    if (bar.jump) {
      navigated = true
      i =
        bar.jump === 'dc'
          ? 0
          : Math.max(
              0,
              bars.findIndex((b) => b.segno),
            )
      continue
    }
    i++
  }
  return out
}
