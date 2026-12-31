// SPDX-License-Identifier: Apache-2.0
/** Tablature under a staff (docs/spec/music/editor.md, Tablature): its lines and fret numbers. */
import type { RenderContext } from 'vexflow/core'
import { TAB_LINE } from './staff-events'
import type { Placed } from './notation-notes'
import type { BarSpec, DrawnFret, DrawnStaff } from './notation-types'

const DIGITS = 13
const GRACE_DIGITS = 10

/** One bar of a staff's tablature; `frets` are where its numbers stand, for a click. */
export function drawTab(
  context: RenderContext,
  bar: BarSpec,
  /** y of the staff's bottom line, which the bar lines run down from */
  staffBottom: number,
  top: number,
  strings: number,
  notes: Placed[],
): { lines: NonNullable<DrawnStaff['tab']>; frets: Map<Placed, DrawnFret[]> } {
  const y = (string: number) => top + (string - 1) * TAB_LINE
  const bottom = y(strings)
  const right = bar.x + bar.width
  const line = (x0: number, y0: number, x1: number, y1: number) =>
    context.beginPath().moveTo(x0, y0).lineTo(x1, y1).stroke()
  const frets = new Map<Placed, DrawnFret[]>()
  /** the room of the numbers on each string: its line stops there */
  const gaps: [number, number][][] = Array.from({ length: strings }, () => [])
  context.openGroup('music-tab')
  context.save()
  for (const p of notes) {
    if (!p.event.frets) continue
    const size = p.event.grace ? GRACE_DIGITS : DIGITS
    context.setFont('serif', size, 'bold')
    const middle = (p.note.getNoteHeadBeginX() + p.note.getNoteHeadEndX()) / 2
    frets.set(
      p,
      p.event.frets.map(({ string, fret, pitch }) => {
        const width = context.measureText(String(fret)).width
        const x = middle - width / 2
        context.fillText(String(fret), x, y(string) + size * 0.34)
        gaps[string - 1]!.push([x - 1.5, x + width + 1.5])
        return { x, w: width, y: y(string), pitch }
      }),
    )
  }
  if (bar.clefAndKey) {
    const size = Math.min(16, ((strings - 1) * TAB_LINE) / 3)
    context.setFont('serif', size, 'bold')
    ;['T', 'A', 'B'].forEach((letter, i) => {
      const width = context.measureText(letter).width
      context.fillText(letter, bar.x + 14 - width / 2, (top + bottom) / 2 + (i - 0.65) * size)
    })
    for (const gap of gaps) gap.push([bar.x + 6, bar.x + 22])
  }
  context.restore()
  gaps.forEach((gap, i) => {
    let from = bar.x
    for (const [x0, x1] of gap.sort((a, b) => a[0] - b[0])) {
      if (x0 > from) line(from, y(i + 1), x0, y(i + 1))
      from = Math.max(from, x1)
    }
    if (right > from) line(from, y(i + 1), right, y(i + 1))
  })
  if (bar.clefAndKey) line(bar.x, staffBottom, bar.x, bottom)
  if (bar.end === 'final' || bar.marks?.repeatEnd) {
    context.fillRect(right - 3, staffBottom, 3, bottom - staffBottom)
    line(right - 6, staffBottom, right - 6, bottom)
  } else {
    line(right, staffBottom, right, bottom)
    if (bar.end === 'double') line(right - 3, staffBottom, right - 3, bottom)
  }
  context.closeGroup()
  return { lines: { top, bottom }, frets }
}
