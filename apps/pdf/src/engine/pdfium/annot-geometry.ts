// SPDX-License-Identifier: Apache-2.0
/** Boxes and points of annotations, in page points. */
import type { Rect } from './links';

export interface Point {
  x: number;
  y: number;
}

export function unionRect(rects: Rect[]): Rect {
  return rects.reduce(
    (acc, r) => ({
      left: Math.min(acc.left, r.left),
      bottom: Math.min(acc.bottom, r.bottom),
      right: Math.max(acc.right, r.right),
      top: Math.max(acc.top, r.top),
    }),
    { left: Infinity, bottom: Infinity, right: -Infinity, top: -Infinity },
  );
}

export function boundsOf(points: Point[], pad = 0): Rect {
  const xs = points.map((p) => p.x);
  const ys = points.map((p) => p.y);
  return {
    left: Math.min(...xs) - pad,
    bottom: Math.min(...ys) - pad,
    right: Math.max(...xs) + pad,
    top: Math.max(...ys) + pad,
  };
}

/**
 * Where a callout line from `from` meets `box`: the middle of the side nearest to it, measured
 * to the side itself, not to its middle, so the line never crosses the text (pdf-agent.md).
 */
export function calloutEnd(box: Rect, from: Point): Point {
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  const midX = (box.left + box.right) / 2;
  const midY = (box.bottom + box.top) / 2;
  const sides = [
    {
      end: { x: box.left, y: midY },
      d: Math.hypot(from.x - box.left, from.y - clamp(from.y, box.bottom, box.top)),
    },
    {
      end: { x: box.right, y: midY },
      d: Math.hypot(from.x - box.right, from.y - clamp(from.y, box.bottom, box.top)),
    },
    {
      end: { x: midX, y: box.bottom },
      d: Math.hypot(from.x - clamp(from.x, box.left, box.right), from.y - box.bottom),
    },
    {
      end: { x: midX, y: box.top },
      d: Math.hypot(from.x - clamp(from.x, box.left, box.right), from.y - box.top),
    },
  ];
  return sides.reduce((a, b) => (b.d < a.d ? b : a)).end;
}
