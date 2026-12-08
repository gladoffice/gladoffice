// SPDX-License-Identifier: Apache-2.0
/**
 * Drawn geometry's output (docs/spec/editors/design-formatting.md, Drawn and compound lines):
 * raw pieces rounded into path data, and a drawing simplified to a point budget. Split from
 * drawn.ts, which re-exports `simplifyDrawn`; the hand-drawn fills (sketchFill.ts) finish their
 * pieces here too.
 */
import type { DrawnGeometry, DrawnLayer } from './drawnKinds'

/** raw pieces rounded to 0.01 px, repeated points and empty rings dropped, with their path data */
export function finish(raw: number[][][]): {
  pieces: number[][][]
  paths: string[]
  points: number
} {
  const pieces: number[][][] = []
  let points = 0
  for (const piece of raw) {
    const rings: number[][] = []
    for (const ring of piece) {
      const out = new Array<number>(ring.length)
      let n = 0
      for (let i = 0; i < ring.length; i += 2) {
        const x = Math.round(ring[i]! * 100) / 100
        const y = Math.round(ring[i + 1]! * 100) / 100
        if (n && out[n - 2] === x && out[n - 1] === y) continue
        out[n++] = x
        out[n++] = y
      }
      out.length = n
      if (out.length >= 6) {
        rings.push(out)
        points += out.length / 2
      }
    }
    if (rings.length) pieces.push(rings)
  }
  return { pieces, paths: pieces.map(piecePath), points }
}

export function countPoints(pieces: number[][][]): number {
  return pieces.reduce((a, p) => a + p.reduce((b, r) => b + r.length / 2, 0), 0)
}

function piecePath(piece: number[][]): string {
  let d = ''
  for (const ring of piece) {
    d += `M${num(ring[0]!)} ${num(ring[1]!)}`
    for (let i = 2; i < ring.length; i += 2) d += `L${num(ring[i]!)} ${num(ring[i + 1]!)}`
    d += 'Z'
  }
  return d
}

/**
 * A number rounded to 0.01 as `String` writes it, from its whole hundredths (integers
 * format much faster than fractions)
 */
function num(v: number): string {
  const c = Math.round(v * 100)
  if (!Number.isSafeInteger(c)) return String(v)
  const a = c < 0 ? -c : c
  const whole = Math.floor(a / 100)
  const frac = a - whole * 100
  const sign = c < 0 ? '-' : ''
  if (frac === 0) return c === 0 ? '0' : `${sign}${whole}`
  return frac % 10 === 0
    ? `${sign}${whole}.${frac / 10}`
    : `${sign}${whole}.${frac < 10 ? '0' : ''}${frac}`
}

/** the layers dropped first, in order, when a drawing is over its point budget */
const DROP: ((l: DrawnLayer) => boolean)[] = [
  (l) => l.tone === 'highlight',
  (l) => l.tone === 'shade' && l.alpha < 1,
  (l) => l.tone === 'hole',
  (l) => l.tone === 'shadow',
]

/**
 * The geometry with at most `max` points (the PowerPoint export's budget): first whole
 * layers go, in order (highlights, translucent shade, holes, shadows; never the body,
 * tint or opaque shade); then each ring is simplified (Ramer–Douglas–Peucker) with a
 * tolerance doubled from 0.25 px until it fits. With `keepPieces` (a hand-drawn fill, whose
 * every stroke and dot counts) a ring of more than four points keeps at least four, so no
 * piece vanishes, and a drawing of very many pieces may stay over `max`; a drawn line lets
 * its specks go.
 */
export function simplifyDrawn(g: DrawnGeometry, max: number, keepPieces = false): DrawnGeometry {
  if (g.points <= max) return g
  let layers = g.layers
  for (const drop of DROP) {
    if (!layers.some(drop)) continue
    layers = layers.filter((l) => !drop(l))
    const points = layers.reduce((a, l) => a + countPoints(l.pieces), 0)
    if (points <= max) return { layers, opacity: g.opacity, points }
  }
  for (let tol = 0.25; ; tol *= 2) {
    const out = layers.map((l) => {
      const pieces = l.pieces
        .map((piece) =>
          piece.map((ring) => simplifyRing(ring, tol, keepPieces)).filter((r) => r.length >= 6),
        )
        .filter((piece) => piece.length)
      return { tone: l.tone, alpha: l.alpha, pieces, paths: pieces.map(piecePath) }
    })
    const n = out.reduce((a, l) => a + countPoints(l.pieces), 0)
    if (n <= max || tol > 64) return { layers: out, opacity: g.opacity, points: n }
  }
}

function simplifyRing(ring: number[], tol: number, floor: boolean): number[] {
  const n = ring.length / 2
  if (n <= 4) return ring
  // split at the point farthest from the first, simplify both halves
  let far = 0
  let fd = -1
  for (let i = 1; i < n; i++) {
    const d = (ring[2 * i]! - ring[0]!) ** 2 + (ring[2 * i + 1]! - ring[1]!) ** 2
    if (d > fd) {
      fd = d
      far = i
    }
  }
  const keep = new Uint8Array(n + 1)
  keep[0] = keep[far] = keep[n] = 1
  const at = (i: number) => (i % n) * 2
  /** the point between a and b farthest from their chord, beyond `min`; -1 if none */
  const farthest = (a: number, b: number, min: number) => {
    const [ax, ay, bx, by] = [ring[at(a)]!, ring[at(a) + 1]!, ring[at(b)]!, ring[at(b) + 1]!]
    const len = Math.hypot(bx - ax, by - ay) || 1
    let best = -1
    let bd = min
    for (let i = a + 1; i < b; i++) {
      const d =
        Math.abs((bx - ax) * (ay - ring[at(i) + 1]!) - (ax - ring[at(i)]!) * (by - ay)) / len
      if (d > bd) {
        bd = d
        best = i
      }
    }
    return best
  }
  const rdp = (a: number, b: number) => {
    const best = farthest(a, b, tol)
    if (best >= 0) {
      keep[best] = 1
      rdp(a, best)
      rdp(best, b)
    }
  }
  // with `floor`, each side keeps its farthest point whatever the tolerance: a ring stays a
  // shape with an inside (a dot a diamond), never a line that the budget would drop
  for (const [a, b] of [
    [0, far],
    [far, n],
  ] as const) {
    const side = floor ? farthest(a, b, -1) : -1
    if (side >= 0) keep[side] = 1
    rdp(a, b)
  }
  const out: number[] = []
  for (let i = 0; i < n; i++) if (keep[i]) out.push(ring[2 * i]!, ring[2 * i + 1]!)
  return out
}
