// SPDX-License-Identifier: Apache-2.0
import { navFill } from '../text/nav-state'
import { LEVELS, texturePalette } from '../textures/tile'
import type { TextureSpec } from '../types'
import { clipPoly, polyArea } from '../utils/polygon'
import {
  area,
  fillColor,
  hex,
  intersect,
  mix,
  parse,
  push,
  ratio,
  relLum,
  wcagSize,
  type Ctx,
  type Item,
  type TextInfo,
} from './critic-base'
import { paintedCore, pathPolys, pathShare, tilt, turnedPoly } from './critic-shapes'
import type { Box, Rgb, Severity } from './critic-types'

interface Ground {
  lo: Rgb
  hi: Rgb
  picture?: Item
  /** the page's own picture (not a texture) shows behind */
  pagePicture?: boolean
  /** how much of the picture shows through what is above it */
  through: number
}

/**
 * A procedural texture over a ground: its tile's colours (editors.md, Shades and procedural
 * textures) from no marks to the strongest its contrast gives, `show` of it seen.
 */
function textureGround(spec: TextureSpec, g: Ground, show: number): Ground {
  const pal = texturePalette(spec)
  const level = (k: number): [Rgb, number] => [
    [pal[k * 4]!, pal[k * 4 + 1]!, pal[k * 4 + 2]!],
    (pal[k * 4 + 3]! / 255) * show,
  ]
  const strong = Math.round(Math.min(1, 2 * spec.contrast) * (LEVELS - 1))
  const all: Rgb[] = []
  let least = 1
  for (const [rgb, a] of [level(0), level(strong)]) {
    all.push(mix(g.lo, rgb, a), mix(g.hi, rgb, a))
    least = Math.min(least, a)
  }
  all.sort((a, b) => relLum(a) - relLum(b))
  return { ...g, lo: all[0]!, hi: all.at(-1)!, through: g.through * (1 - least) }
}

/** the ground behind a text's centre, composited in paint order from the page background */
function groundOf(c: Ctx, t: TextInfo): Ground {
  const bg = fillColor(c.page.background)
  const base: Rgb = bg ? mix([255, 255, 255], bg.rgb, bg.a) : [255, 255, 255]
  let g: Ground = { lo: base, hi: base, through: 0 }
  const page = c.page.backgroundImage
  if (page?.src) {
    const show = 1 - (page.transparency ?? 0)
    g = page.texture
      ? textureGround(page.texture, g, show)
      : {
          lo: mix(base, [0, 0, 0], show),
          hi: mix(base, [255, 255, 255], show),
          through: show,
          pagePicture: true,
        }
  }
  const covered = (b: Box) => area(intersect(b, t.ink)) >= 0.5 * area(t.ink)
  for (const it of c.items) {
    if (it.order >= t.item.order) continue
    const el = it.el
    // a turned fill by its turned outline; under text turned with it (a card and its text in
    // a tilted group) by its own box
    const deg = it.turned && it.frame !== t.item.frame ? tilt(it, t.item.angle) : 0
    if (deg) {
      if (polyArea(clipPoly(turnedPoly(it, deg, true), t.ink)) < 0.5 * area(t.ink)) continue
    } else {
      const outlines = el.type === 'shape' ? pathPolys(el, it.box) : []
      // one outline says where the shape paints; several may overlap, which even-odd takes for
      // a hole, so a preset's middle counts too
      const exact = el.type === 'shape' && (!!el.path || outlines.length === 1)
      if ((exact || !covered(paintedCore(it))) && pathShare(outlines, t.ink) < 0.5) continue
    }
    let paint: { rgb: Rgb; a: number } | undefined
    let picture = false
    if (el.type === 'shape') {
      if (el.fillImage?.texture) {
        g = textureGround(el.fillImage.texture, g, it.opacity)
        continue
      }
      if (el.fillImage?.src) picture = true
      else paint = fillColor(el.fill)
    } else if (el.type === 'image') {
      if (!el.src || el.generated || el.equation) continue
      if (el.role === 'icon' || el.role === 'logo') continue
      picture = true
    } else continue
    if (picture) {
      const a = it.opacity
      g = {
        lo: mix(g.lo, [0, 0, 0], a),
        hi: mix(g.hi, [255, 255, 255], a),
        picture: it,
        through: a,
      }
      continue
    }
    if (!paint) continue
    const a = paint.a * it.opacity
    const covers = a > 0.97
    g = {
      lo: mix(g.lo, paint.rgb, a),
      hi: mix(g.hi, paint.rgb, a),
      picture: covers ? undefined : g.picture,
      pagePicture: covers ? undefined : g.pagePicture,
      through: g.through * (1 - a),
    }
  }
  // a text's own background, or the chip of a nav link on its own page
  const own = parse(t.el.backgroundColor ?? navFill(t.el))
  if (own && own.a > 0.5)
    g = {
      lo: mix(g.lo, own.rgb, own.a),
      hi: mix(g.hi, own.rgb, own.a),
      through: g.through * (1 - own.a),
    }
  return g
}

/** the sRGB grey of a relative luminance */
function greyOf(lum: number): Rgb {
  const s = lum <= 0.03928 / 12.92 ? lum * 12.92 : 1.055 * lum ** (1 / 2.4) - 0.055
  const v = Math.max(0, Math.min(255, s * 255))
  return [v, v, v]
}

/**
 * A form control's label measured as a text: a field's and a toggle's on what lies behind
 * the control (the label sits above or beside the field), a button's caption on its own fill.
 */
export function checkFormContrast(c: Ctx, it: Item): void {
  const el = it.el
  const paint = el.type === 'form' ? parse(el.color) : undefined
  if (el.type !== 'form' || !paint || !el.label.trim()) return
  const button = el.control === 'button'
  const toggle = el.control === 'checkbox' || el.control === 'radio'
  const [x, y, w, h] = it.box
  const t = {
    item: it,
    el: { ...el, backgroundColor: button ? el.fill : undefined },
    ink: button || toggle ? it.box : ([x, y, w, Math.min(h, el.fontSize * 1.25)] as Box),
    runs: [{ ...paint, size: el.fontSize, bold: el.fontWeight >= 700 }],
  }
  checkContrast(c, t as unknown as TextInfo)
}

/** the nearest darker and lighter shades of a colour that read on every ground, nearest first */
function readable(rgb: Rgb, grounds: Rgb[], need: number, opacity: number): string[] {
  const reads = (c: Rgb) =>
    grounds.every((g) => ratio(relLum(mix(g, c, opacity)), relLum(g)) >= need)
  const shades = ([0, 255] as const).flatMap((end) => {
    for (let step = 1; step <= 10; step++) {
      const shade = parse(hex(mix(rgb, [end, end, end], step / 10)))!.rgb
      if (reads(shade)) return [{ step, color: hex(shade) }]
    }
    return []
  })
  return shades.sort((a, b) => a.step - b.step).map((s) => s.color)
}

export function checkContrast(c: Ctx, t: TextInfo): void {
  if (t.item.opacity < 0.35 || !t.runs.length) return
  const g = groundOf(c, t)
  const helped = !!(t.el.shadow || (t.el.strokeWidth && t.el.strokeColor))
  const pictured = (!!g.picture || !!g.pagePicture) && g.through > 0.05
  // the pixels behind the text where the caller drew the page, else the composited fills
  const sample = c.opts.ground?.(c.index, t.ink)
  const scrimmed = pictured && g.through <= 0.5
  const grounds: Rgb[] = sample
    ? [sample.loRgb ?? greyOf(sample.lo), sample.hiRgb ?? greyOf(sample.hi)]
    : [g.lo, g.hi]
  // each run against its own AA threshold: the worst share of its need
  let worst = Infinity
  let worstColor: Rgb = t.runs[0]!.rgb
  let need = 4.5
  let large = false
  for (const run of t.runs) {
    const size = wcagSize(c, run.size)
    const big = size >= 24 || (run.bold && size >= 18.66)
    const needs = big ? 3 : 4.5
    // the colour's own alpha and the element's opacity, composited in sRGB
    const a = run.a * t.item.opacity
    for (const ground of grounds) {
      const r = ratio(relLum(mix(ground, run.rgb, a)), relLum(ground))
      if (r / needs < worst / need) {
        worst = r
        worstColor = run.rgb
        need = needs
        large = big
      }
    }
  }
  if (worst >= need) return
  const ids = [t.el.id, ...(g.picture ? [g.picture.el.id] : [])]
  if (pictured && !sample) {
    if (scrimmed || helped) return
    push(c, {
      check: 'text-on-picture',
      severity: 'info',
      ids,
      box: t.ink,
      message: 'text sits on a picture with no scrim; its contrast was not measured here',
      fix: 'look at it with render, or put a translucent shape (a scrim) between the picture and the text',
    })
    return
  }
  if (sample && sample.std > 0.12) {
    push(c, {
      check: pictured ? 'text-on-picture' : 'contrast',
      severity: helped ? 'info' : 'warn',
      ids,
      box: t.ink,
      message: `text sits on a busy ${pictured ? 'part of the picture' : 'ground'} (contrast down to ${worst.toFixed(1)}:1, needs ${need})`,
      fix: 'add a scrim (a translucent dark or light shape behind the text), move the text to a calm area, or give it a text shadow',
    })
    return
  }
  const severity: Severity = worst < 2 && !large ? 'error' : 'warn'
  const lum = sample ? (sample.lo + sample.hi) / 2 : relLum(mix(g.lo, g.hi, 0.5))
  push(c, {
    check: 'contrast',
    severity: helped && severity === 'warn' ? 'info' : severity,
    ids,
    box: t.ink,
    message: `contrast ${worst.toFixed(2)}:1 for ${hex(worstColor)} text, needs ${need}:1 (WCAG AA${large ? ' large' : ''})`,
    fix: `use a ${lum > 0.18 ? 'darker' : 'lighter'} text colour or ground`,
    tries: readable(worstColor, grounds, need, t.item.opacity).map((color) => [
      { op: 'updateElement', id: t.el.id, set: { color } },
    ]),
  })
}
