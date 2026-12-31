// SPDX-License-Identifier: Apache-2.0
/** ms between two placements of the playing cursor; it glides from one to the next (cursor.css) */
const PLACE_MS = 100

/**
 * Places the playing cursor where the music is about ten times a second
 * (docs/testing/background-tabs.md, In front: Music playing). `place` gets the position, the
 * seconds of music since the last placement (NaN at the first) and the ms the glide lasts: the
 * time between the last two placements, more than PLACE_MS at a low frame rate, where a shorter
 * glide would stop and go.
 */
export function followCursor(
  position: () => number,
  place: (at: number, moved: number, ms: number) => void,
): () => void {
  let placed = -Infinity
  let last = NaN
  const tick = (time: number) => {
    if (time - placed >= PLACE_MS) {
      const at = position()
      place(at, at - last, Math.min(time - placed, 2 * PLACE_MS))
      placed = time
      last = at
    }
    frame = requestAnimationFrame(tick)
  }
  let frame = requestAnimationFrame(tick)
  return () => cancelAnimationFrame(frame)
}
