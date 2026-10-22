// SPDX-License-Identifier: Apache-2.0
// Carve (docs/spec/motion.md, 2.6 and 9.12): relief carving and embossing. The element
// fades in while a raking light comes down from overhead to `angle` above the surface and
// an emboss of its own luminance deepens to `depth`; it holds, then the light goes back up
// and the relief flattens into the element as designed. The renderer draws one SVG
// lighting filter per frame (MotionParts, `gc-<id>-<frame>`), as it draws the boil's; the
// frame field `carve` steps through them.
import type { MotionEffect } from '../registry'
import { lossy, num } from './kit'

/** the lighting filters an element carries */
export const CARVE_FRAMES = 12

/**
 * Frame `k` of `n`: the light's elevation (degrees), the surface's depth and the diffuse
 * constant that lights a flat surface at one half, so flat parts keep their colour and
 * only slopes lighten or darken. The last frame is flat: the element as it is.
 */
export function carveFrame(k: number, n: number, angle: number, depth: number) {
  const q = n > 1 ? Math.min(1, Math.max(0, k / (n - 1))) : 1
  // up by 60 % of the run, held, down over the last third
  const a = Math.min(1, 1.6 * q) * Math.min(1, 3 * (1 - q))
  const elevation = 90 - (90 - Math.min(80, Math.max(10, angle))) * a
  return {
    elevation: Math.round(elevation * 100) / 100,
    depth: Math.round(Math.max(0, depth) * a * 100) / 100,
    kd: 0.5 / Math.sin((Math.round(elevation * 100) / 100) * (Math.PI / 180)),
  }
}

/** the carve's parameters: its light's final angle and the relief's depth */
export const carveParams = (params: Record<string, unknown>) => ({
  angle: num(params.angle, 35),
  depth: Math.min(12, num(params.depth, 4)),
})

export const carve: MotionEffect = {
  id: 'carve',
  kind: 'entrance',
  duration: 1400,
  easing: 'linear',
  params: { angle: 35, depth: 4 },
  keyframes: () => [
    { o: 0, opacity: 0, carve: 0 },
    { o: 0.15, opacity: 1 },
    ...Array.from({ length: CARVE_FRAMES - 1 }, (_, i) => ({
      o: (i + 1) / CARVE_FRAMES,
      carve: i + 1,
    })),
    { o: 1, carve: CARVE_FRAMES - 1 },
  ],
  reduced: 'fade',
  pptx: lossy('fade'),
  video: 'the lighting filter per frame (an SVG filter the frame renderer can apply)',
}
