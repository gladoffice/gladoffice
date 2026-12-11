// SPDX-License-Identifier: Apache-2.0
/** A system's slurs as engraved curves (docs/spec/music/editor.md, Bar context). */
import { Curve, type RenderContext } from 'vexflow/core'
import type { Placed } from './notation-notes'
import type { SystemSpec } from './notation-types'
import type { SlurEnd } from './slur-spans'

export interface SlurView {
  context: RenderContext
  /** each staff's placed notes */
  lines: Placed[][]
  group: (name: string, draw: () => void, data?: Record<string, string>) => void
  topLine: (s: number) => number
  bottomLine: (s: number) => number
  systemStart: number
  systemEnd: number
}

type Piece = { staff: number; cross: boolean; from?: Placed; to?: Placed }

/** Slurs: below stem-up notes, above stem-down (and mixed) ones, nested ones further out. */
export function drawSlurs(view: SlurView, spec: SystemSpec) {
  const { context, lines, group, topLine, bottomLine, systemStart, systemEnd } = view
  const placedOf = new Map<unknown, Placed>(lines.flat().map((p) => [p.event, p]))
  const placed = (at?: SlurEnd) =>
    at && placedOf.get(spec.bars[at.bar]?.events[at.staff]?.[at.event])
  const pieces: Piece[] = []
  for (const span of spec.slurs ?? []) {
    const from = placed(span.from),
      to = placed(span.to)
    if ((span.from && !from) || (span.to && !to)) continue
    const staff = span.from?.staff ?? span.to?.staff ?? span.staff ?? 0
    pieces.push({ staff, cross: !!span.to && span.to.staff !== staff, from, to })
  }
  const sideOf = (piece: Piece): 1 | -1 => {
    const ends = [piece.from, piece.to].filter((p): p is Placed => !!p)
    if (!ends.length) return -1
    // With several voices the first voice's slurs go above, the second's below.
    if (ends[0]!.multi) return ends[0]!.note.getStemDirection() === 1 ? -1 : 1
    return ends.every((p) => p.note.getStemDirection() === 1) ? 1 : -1
  }
  const stemSide = (p: Placed, dir: number) =>
    p.note.hasStem() && p.note.getStemDirection() === -dir
  const anchor = (p: Placed, dir: number) => {
    if (stemSide(p, dir)) return { x: p.note.getStemX(), y: p.note.getStemExtents().topY + dir * 4 }
    const ys = p.note.getYs()
    return {
      x: p.note.getAbsoluteX() + p.note.getGlyphWidth() / 2,
      y: (dir > 0 ? Math.max(...ys) : Math.min(...ys)) + dir * (p.event.grace ? 5 : 7),
    }
  }
  const reach = (p: Placed, dir: number) => {
    const ys = p.note.getYs()
    let y = (dir > 0 ? Math.max(...ys) : Math.min(...ys)) + dir * 5
    if (stemSide(p, dir))
      y = dir * Math.max(dir * y, dir * (p.note.getStemExtents().topY + dir * 3))
    return y
  }
  const shapes = pieces.map((piece) => {
    const dir = sideOf(piece)
    const a = piece.from && anchor(piece.from, dir),
      b = piece.to && anchor(piece.to, dir)
    const s = piece.staff
    const edge = a?.y ?? b?.y ?? (dir < 0 ? topLine(s) - 12 : bottomLine(s) + 12)
    const start = a ?? { x: systemStart, y: edge }
    const end = b ?? { x: systemEnd, y: start.y }
    return { piece, dir, start, end, level: 0 }
  })
  const span = (shape: (typeof shapes)[number]) => shape.end.x - shape.start.x
  const bySpan = shapes.slice().sort((a, b) => span(a) - span(b))
  for (const shape of bySpan)
    for (const inner of bySpan)
      if (
        inner !== shape &&
        inner.dir === shape.dir &&
        inner.piece.staff === shape.piece.staff &&
        span(inner) < span(shape) &&
        inner.start.x >= shape.start.x - 1 &&
        inner.end.x <= shape.end.x + 1
      )
        shape.level = Math.max(shape.level, inner.level + 1)
  for (const { piece, dir, start, end, level } of shapes) {
    const length = end.x - start.x
    if (length <= 2) continue
    const lift = level * 5
    const y0 = start.y + dir * lift,
      y1 = end.y + dir * lift
    let height = Math.min(22, Math.max(8, length * 0.08)) + level * 6
    const voices = [piece.from?.voice, piece.to?.voice].filter((v) => v !== undefined)
    // a slur from staff to staff keeps its plain arch: the notes it passes are on two staves
    for (const p of piece.cross ? [] : (lines[piece.staff] ?? [])) {
      if (p.event.grace || (voices.length && !voices.includes(p.voice))) continue
      const t = (p.note.getAbsoluteX() + p.note.getGlyphWidth() / 2 - start.x) / length
      if (t <= 0.02 || t >= 0.98) continue
      const need = (reach(p, dir) - (y0 + (y1 - y0) * t)) * dir
      const at = Math.min(0.85, Math.max(0.15, t))
      height = Math.max(height, need / (3 * at * (1 - at)) + level * 4)
    }
    const host = (piece.from ?? piece.to ?? lines[piece.staff]?.[0])?.note
    if (!host) continue
    const grace = !!(piece.from?.event.grace || piece.to?.event.grace)
    group(
      'music-slur',
      () =>
        new Curve(host, undefined, {
          thickness: grace ? 1.5 : 2,
          xShift: 0,
          yShift: 0,
          cps: [
            { x: 0, y: Math.min(60, height) },
            { x: 0, y: Math.min(60, height) },
          ],
        })
          .setContext(context)
          .renderCurve({ firstX: start.x, firstY: y0, lastX: end.x, lastY: y1, direction: dir }),
      {
        level: String(level),
        side: dir < 0 ? 'above' : 'below',
        ...(!piece.from || !piece.to
          ? { open: !piece.from && !piece.to ? 'both' : piece.from ? 'end' : 'start' }
          : {}),
      },
    )
  }
}
