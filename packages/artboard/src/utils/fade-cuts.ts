// SPDX-License-Identifier: Apache-2.0
// The slices that hide a fading stroke's end (docs/spec/editors/design-formatting.md, Stroke
// fade), for every renderer: pure, no imports (the video worker paints them too).

/** slices the faded stretch is cut into */
const FADE_SLICES = 24

/**
 * The slices hiding the faded stretch of a stroke `len` px long whose last `share` fades:
 * each from `start` to the stroke's `end` px, hidden by `cut` (0–1). They stack, so no two
 * slices meet edge to edge (antialiased edges side by side leave seams): past the k-th of
 * n starts, k/n is hidden; the last hides the rest wholly (its end cap with it: `last`).
 */
export function fadeCuts(
  len: number,
  share: number,
): { start: number; end: number; cut: number; last: boolean }[] {
  if (!(len > 0) || !(share > 0)) return []
  const from = len * (1 - Math.min(1, share))
  const step = (len - from) / FADE_SLICES
  const r = (n: number) => Math.round(n * 1e4) / 1e4
  return Array.from({ length: FADE_SLICES }, (_, i) => ({
    start: r(from + step * i),
    end: r(len),
    // what is left after k − 1 slices times (1 − cut) is what is left after k
    cut: i === FADE_SLICES - 1 ? 1 : r(1 - (FADE_SLICES - i - 1) / (FADE_SLICES - i)),
    last: i === FADE_SLICES - 1,
  }))
}

/**
 * The mask's content hiding the faded stretch of path `d` (`len` px long): a white ground
 * over `box` [x, y, w, h], then each slice a black dash of the path. `cap` is the stroke's
 * own (the last slice takes it, the others butt); `nonScaling` for a path drawn in a
 * stretched box (ShapeBody), whose dashes are in page px.
 */
export function fadeMaskSvg(
  d: string,
  len: number,
  share: number,
  width: number,
  cap: 'butt' | 'round' | 'square',
  box: [number, number, number, number],
  nonScaling = false,
): string {
  const n = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0)
  const safe = d.replace(/[^\d\s.,eE+\-MmLlHhVvCcSsQqTtAaZz]/g, '')
  const w = n(width + 2)
  const effect = nonScaling ? ' vector-effect="non-scaling-stroke"' : ''
  return (
    `<rect x="${n(box[0])}" y="${n(box[1])}" width="${n(box[2])}" height="${n(box[3])}" fill="#fff"/>` +
    fadeCuts(len, share)
      .map(
        (c) =>
          `<path d="${safe}" fill="none" stroke="#000" stroke-opacity="${c.cut}" stroke-width="${w}" stroke-linecap="${c.last ? cap : 'butt'}" stroke-dasharray="${n(c.end - c.start)} ${n(len * 3)}" stroke-dashoffset="${n(-c.start)}"${effect}/>`,
      )
      .join('')
  )
}
