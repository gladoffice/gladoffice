// SPDX-License-Identifier: Apache-2.0
/**
 * A road landscape's first-person view (docs/spec/fly-through.md, 3.3, Landscapes): ski tips
 * and pole tips, or a generic single-seater's nose, front wing and front wheels, in the frame's
 * bottom margin (never above 14 % of its height), still at rest and swaying a little in flight.
 * Drawn on top of the landscape (`source-over`); the slide's elements are above the fly-through.
 */
import type { Ctx2D } from '../../lightfield/draw'

export type Foreground = 'skis' | 'car'

/** the share of the frame's height the foreground may take from the bottom */
export const FOREGROUND_MARGIN = 0.14

function skis(ctx: Ctx2D, w: number, h: number, k: number) {
  const top = h * (1 - FOREGROUND_MARGIN)
  for (const side of [-1, 1]) {
    // a ski: a long narrow quad rising to a curled tip, the two converging upward
    const x0 = w / 2 + side * 230 * k
    const x1 = w / 2 + side * 120 * k
    ctx.fillStyle = '#d7263d'
    ctx.beginPath()
    ctx.moveTo(x0 - 70 * k, h + 4)
    ctx.lineTo(x0 + 70 * k, h + 4)
    ctx.lineTo(x1 + 34 * k, top + 26 * k)
    ctx.quadraticCurveTo(x1, top - 6 * k, x1 - 34 * k, top + 26 * k)
    ctx.closePath()
    ctx.fill()
    ctx.fillStyle = 'rgba(255,255,255,0.75)'
    ctx.beginPath()
    ctx.moveTo(x0 - 8 * k, h + 4)
    ctx.lineTo(x0 + 8 * k, h + 4)
    ctx.lineTo(x1 + 4 * k, top + 30 * k)
    ctx.lineTo(x1 - 4 * k, top + 30 * k)
    ctx.closePath()
    ctx.fill()
    // a pole's tip with its basket at the side
    const px = w / 2 + side * 640 * k
    ctx.strokeStyle = '#2b2d33'
    ctx.lineWidth = 7 * k
    ctx.beginPath()
    ctx.moveTo(px + side * 60 * k, h + 4)
    ctx.lineTo(px, top + 40 * k)
    ctx.stroke()
    ctx.fillStyle = '#2b2d33'
    ctx.beginPath()
    ctx.ellipse(px + side * 12 * k, top + 62 * k, 26 * k, 9 * k, 0, 0, Math.PI * 2)
    ctx.fill()
  }
}

function car(ctx: Ctx2D, w: number, h: number, k: number) {
  const top = h * (1 - FOREGROUND_MARGIN)
  // the front wheels at the bottom corners
  for (const side of [-1, 1]) {
    const x = w / 2 + side * 560 * k
    ctx.fillStyle = '#16171a'
    ctx.beginPath()
    ctx.roundRect(x - 95 * k, top + 30 * k, 190 * k, h - top, 26 * k)
    ctx.fill()
    ctx.fillStyle = '#3b3d44'
    ctx.fillRect(x - 70 * k, top + 48 * k, 140 * k, 10 * k)
  }
  // the front wing across the bottom, the nose cone rising to the middle
  ctx.fillStyle = '#2a64c4'
  ctx.fillRect(w / 2 - 470 * k, h - 46 * k, 940 * k, 30 * k)
  ctx.fillStyle = '#f2f2f2'
  ctx.fillRect(w / 2 - 470 * k, h - 52 * k, 940 * k, 8 * k)
  ctx.fillStyle = '#2a64c4'
  ctx.beginPath()
  ctx.moveTo(w / 2 - 200 * k, h + 4)
  ctx.lineTo(w / 2 + 200 * k, h + 4)
  ctx.lineTo(w / 2 + 46 * k, top + 8 * k)
  ctx.lineTo(w / 2 - 46 * k, top + 8 * k)
  ctx.closePath()
  ctx.fill()
  ctx.fillStyle = '#f2f2f2'
  ctx.beginPath()
  ctx.moveTo(w / 2 - 14 * k, h + 4)
  ctx.lineTo(w / 2 + 14 * k, h + 4)
  ctx.lineTo(w / 2 + 6 * k, top + 10 * k)
  ctx.lineTo(w / 2 - 6 * k, top + 10 * k)
  ctx.closePath()
  ctx.fill()
}

/**
 * Paints the first-person view at driver `t` (`ms` its clock): still at a stop, in flight a
 * small roll and side shift by `sin(π u)`, the car also a fine vibration
 */
export function paintForeground(
  ctx: Ctx2D,
  kind: Foreground,
  w: number,
  h: number,
  t: number,
  ms: number,
): void {
  const k = h / 1080
  const u = t - Math.floor(t)
  const s = Math.sin(Math.PI * u)
  ctx.save()
  ctx.globalCompositeOperation = 'source-over'
  if (s > 1e-6) {
    const shake = kind === 'car' ? Math.sin(ms / 23) * 1.5 * k * s : 0
    ctx.translate(w / 2 + Math.sin(ms / 400) * 14 * k * s, h + shake)
    ctx.rotate(Math.sin(ms / 650) * 0.012 * s)
    ctx.translate(-w / 2, -h)
  }
  if (kind === 'skis') skis(ctx, w, h, k)
  else car(ctx, w, h, k)
  ctx.restore()
}
