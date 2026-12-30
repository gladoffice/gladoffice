// SPDX-License-Identifier: Apache-2.0

/** two fingers: their middle and their distance, in viewport pixels */
export function fingers(ax: number, ay: number, bx: number, by: number) {
  return { x: (ax + bx) / 2, y: (ay + by) / 2, d: Math.hypot(bx - ax, by - ay) }
}

/** the view of a pinch that started at `start` with the fingers at `from` and now has them at `to` */
export function startPinch(
  from: ReturnType<typeof fingers>,
  start: { x: number; y: number; zoom: number },
  limit: (zoom: number) => number,
) {
  const x = (from.x - start.x) / start.zoom
  const y = (from.y - start.y) / start.zoom
  return (to: typeof from) => {
    const zoom = limit(start.zoom * (to.d / Math.max(1, from.d)))
    return { zoom, x: to.x - x * zoom, y: to.y - y * zoom }
  }
}
