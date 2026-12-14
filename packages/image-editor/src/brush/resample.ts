// SPDX-License-Identifier: Apache-2.0
// Arc-length resampling (docs/spec/image-editor.md, Brush engine › Dynamics): the dabs fall at
// even steps along the path, so a path drawn with many points or few gives the same stroke.
// Incremental, so a pointer's points and an agent's whole list go through the same code.

export interface StrokePoint {
  x: number
  y: number
  /** 0–1; 1 when missing (a mouse, or an agent that sends none) */
  pressure?: number
  /** ms */
  time?: number
}

export interface Dab {
  x: number
  y: number
  pressure: number
  /** ms, interpolated; 0 when the points carry none */
  time: number
  /** along the path from the first point, px */
  distance: number
  /** radians, the direction of travel (0: along +x); 0 for a single point */
  direction: number
  /** px/ms over the segment the dab is on; 0 without times */
  speed: number
}

/** how far past a segment's end a dab may fall and still be laid at its end (float error), px */
const END_SLACK = 1e-6

/**
 * Lays dabs along points pushed one by one: the first at the first point, each next one
 * `step(previous dab)` px further along the path (at least 0.1 px).
 */
export class Resampler {
  private last: StrokePoint | null = null
  /** the path's length up to `last` */
  private length = 0
  private next = 0
  private timed = true

  constructor(private readonly step: (dab: Dab) => number) {}

  /** the dabs up to `p` that were not laid before; the first waits for the first move, which gives its direction */
  push(p: StrokePoint): Dab[] {
    const a = this.last
    this.timed &&= p.time !== undefined
    if (!a) {
      this.last = p
      return []
    }
    const len = Math.hypot(p.x - a.x, p.y - a.y)
    if (!len) {
      // a pen held still: its pressure and time move on, so the next move starts from them
      this.last = p
      return []
    }
    const dt = this.timed ? p.time! - a.time! : 0
    const direction = Math.atan2(p.y - a.y, p.x - a.x)
    const speed = dt > 0 ? len / dt : 0
    const dabs: Dab[] = []
    while (this.next <= this.length + len + END_SLACK) {
      const t = Math.min(1, (this.next - this.length) / len)
      const lerp = (u: number, v: number) => u + (v - u) * t
      const dab = {
        x: lerp(a.x, p.x),
        y: lerp(a.y, p.y),
        pressure: lerp(a.pressure ?? 1, p.pressure ?? 1),
        time: this.timed ? lerp(a.time!, p.time!) : 0,
        distance: this.next,
        direction,
        speed,
      }
      dabs.push(dab)
      this.next = this.advance(dab)
    }
    this.length += len
    this.last = p
    return dabs
  }

  /** ends the stroke: a stroke that never moved is one dab at its point */
  end(): Dab[] {
    const p = this.last
    if (!p || this.length) return []
    return [
      {
        x: p.x,
        y: p.y,
        pressure: p.pressure ?? 1,
        time: p.time ?? 0,
        distance: 0,
        direction: 0,
        speed: 0,
      },
    ]
  }

  private advance(dab: Dab): number {
    return dab.distance + Math.max(0.1, this.step(dab))
  }
}

export function resample(points: readonly StrokePoint[], step: (dab: Dab) => number): Dab[] {
  const r = new Resampler(step)
  return [...points.flatMap((p) => r.push(p)), ...r.end()]
}
