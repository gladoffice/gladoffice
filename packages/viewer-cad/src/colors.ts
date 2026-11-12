// SPDX-License-Identifier: Apache-2.0
/**
 * The colours of a drawing (docs/spec/viewers.md, CAD drawing › Colours): the AutoCAD
 * Colour Index and the two grounds. These are document content, not chrome: they never
 * follow the theme.
 */

export type Ground = 'dark' | 'light'

/** the ground a drawing is shown on, as 0xRRGGBB (dark first, as CAD programs draw) */
export const GROUNDS: Record<Ground, number> = { dark: 0x212830, light: 0xffffff }

/** what a colour too close to the ground is drawn in instead */
const OPPOSITE: Record<Ground, number> = { dark: 0xffffff, light: 0x000000 }

/** ACI 1–9 and the grays 250–255; 10–249 are the hue wheel (`aci`) */
const BASE: Record<number, number> = {
  1: 0xff0000,
  2: 0xffff00,
  3: 0x00ff00,
  4: 0x00ffff,
  5: 0x0000ff,
  6: 0xff00ff,
  7: 0xffffff,
  8: 0x808080,
  9: 0xc0c0c0,
  250: 0x333333,
  251: 0x505050,
  252: 0x696969,
  253: 0x828282,
  254: 0xbebebe,
  255: 0xffffff,
}

/** the five values of the hue wheel's rows, brightest first */
const VALUES = [255, 165, 127, 76, 38]

/**
 * The AutoCAD Colour Index as 0xRRGGBB. 10–249 are 24 hues 15° apart, each in five values,
 * full and half saturated (an odd index), as AutoCAD's table has them.
 */
export function aci(index: number): number {
  const base = BASE[index]
  if (base !== undefined) return base
  if (index < 10 || index > 249) return 0xffffff
  const step = index - 10
  const hue = Math.floor(step / 10) * 15
  const value = VALUES[Math.floor((step % 10) / 2)]!
  const low = step % 2 ? value / 2 : 0
  const channel = (offset: number) => {
    // a hue's distance from the channel's own, in sixths of the wheel
    const h = (((hue - offset) % 360) + 360) % 360
    const ramp = h <= 60 || h >= 300 ? 1 : h < 120 ? (120 - h) / 60 : h > 240 ? (h - 240) / 60 : 0
    return Math.floor(low + (value - low) * ramp)
  }
  return (channel(0) << 16) | (channel(120) << 8) | channel(240)
}

function luminance(color: number): number {
  const linear = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return (
    0.2126 * linear((color >> 16) & 255) +
    0.7152 * linear((color >> 8) & 255) +
    0.0722 * linear(color & 255)
  )
}

/**
 * The colour an entity is drawn in on `ground`: its own, unless it is too close to the
 * ground to see (colour 7 on white, a dark gray on the dark ground), then the opposite.
 */
export function inkOn(color: number, ground: Ground): number {
  const a = luminance(color)
  const b = luminance(GROUNDS[ground])
  const contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
  return contrast < 1.6 ? OPPOSITE[ground] : color
}

/** `#rrggbb` */
export function hex(color: number): string {
  return `#${color.toString(16).padStart(6, '0')}`
}
