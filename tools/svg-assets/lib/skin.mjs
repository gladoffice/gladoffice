// SPDX-License-Identifier: Apache-2.0
// Skin rules (owner, 2026-11-18, the 6.2 A/B redraws): one skin across the figure, and no
// small patches of another skin tone on the hands and arms (docs/spec/svg-asset-library.md).
import { SET_STYLES } from './styles.mjs'

/** How far a skin fill may sit from the base skin: CIE L* and hue angle (degrees). */
const SKIN_L = 12
const SKIN_HUE = 10
/** A skin patch smaller than this share of the head's box is a blob. */
const SKIN_BLOB = 0.02

const HEX = /^#[0-9a-f]{6}$/i
const ARM = /^(hand|forearm|upper-arm)-[lr]$/

/** CIE Lab of a #rrggbb colour (D65). */
function lab(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  })
  const f = (t) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116)
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047)
  const y = f(0.2126 * r + 0.7152 * g + 0.0722 * b)
  const z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883)
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)]
}

const hueGap = (a, b) => {
  const d = Math.abs(Math.atan2(a[2], a[1]) - Math.atan2(b[2], b[1])) * (180 / Math.PI)
  return Math.min(d, 360 - d)
}

function paintOf(el, name) {
  for (let p = el; p; p = p.parent) if (p.attrs?.has(name)) return p.attrs.get(name)
  return undefined
}

function area(points) {
  let a = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++)
    a += points[j][0] * points[i][1] - points[i][0] * points[j][1]
  return Math.abs(a / 2)
}

/**
 * skin-consistency and skin-blob for an asset that uses the `skin` swatch (not shaded-game). `colours` maps
 * swatch ids (and id.tone) to their #rrggbb colour.
 */
export function checkSkin({ m, shapes, colours, warn }) {
  // shaded-game models form through value and rim light, with its own tone rules.
  // Set styles that shade with gradients model form through value too (lib/styles.mjs).
  if (m?.style === 'shaded-game' || SET_STYLES[m?.style]?.gradients) return
  const base = colours.get('skin')
  if (!base || !HEX.test(base)) return
  const skin = shapes.filter(
    (s) => s.filled && s.points.length > 2 && (s.swatch ?? '').split('.')[0] === 'skin',
  )
  if (!skin.length) return
  const ref = lab(base)
  // skin-consistency: every skin fill reads as the same skin (the far side one modest step darker).
  const off = new Map()
  for (const s of skin) {
    const fill = paintOf(s.el, 'fill')
    if (!HEX.test(fill ?? '')) continue
    const c = lab(fill)
    const dl = Math.abs(c[0] - ref[0])
    const dh = hueGap(c, ref)
    if (dl > SKIN_L || dh > SKIN_HUE)
      off.set(fill.toLowerCase(), [s.swatch, dl, dh, [...(off.get(fill.toLowerCase())?.[3] ?? []), s.bone ?? '-']])
  }
  // a set style keeps its source's colours (lib/styles.mjs)
  if (!SET_STYLES[m?.style])
    for (const [fill, [swatch, dl, dh, bones]] of off)
      warn(
        'skin-consistency',
        `the skin fill ${fill} (${swatch}, on ${[...new Set(bones)].join(', ')}) is ${dl.toFixed(0)} L* and ${dh.toFixed(0)}° of hue from the base skin ${base}; every skin part reads as one skin: the far side at most one step darker (L* within ${SKIN_L}, hue within ${SKIN_HUE}°), through the skin swatch's shade tone`,
      )
  // skin-blob: no small patch of another skin tone inside a hand or arm.
  const head = shapes.filter((s) => s.bone === 'head').flatMap((s) => s.points)
  if (!head.length) return
  const xs = head.map((q) => q[0])
  const ys = head.map((q) => q[1])
  const headArea = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
  const byBone = new Map()
  for (const s of skin) if (s.bone && ARM.test(s.bone)) byBone.set(s.bone, [...(byBone.get(s.bone) ?? []), s])
  for (const [bone, list] of byBone) {
    const main = list.reduce((a, b) => (area(b.points) > area(a.points) ? b : a))
    const mainFill = (paintOf(main.el, 'fill') ?? '').toLowerCase()
    const blobs = list.filter(
      (s) =>
        s !== main &&
        (paintOf(s.el, 'fill') ?? '').toLowerCase() !== mainFill &&
        area(s.points) < SKIN_BLOB * headArea,
    )
    if (blobs.length)
      warn(
        'skin-blob',
        `${bone} has ${blobs.length} small patch${blobs.length > 1 ? 'es' : ''} of another skin tone (under ${SKIN_BLOB * 100} % of the head's box); show thumbs and knuckles by the silhouette or one inner line, never a coloured patch: at a 120 px thumbnail they read as blotches`,
      )
  }
}
