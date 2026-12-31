// SPDX-License-Identifier: Apache-2.0
// Drawing helpers of the drawn subjects (docs/spec/svg-asset-library.md, 10, Own motions):
// shapes as functions, one palette for the family, the asset file with its metadata written
// from what the drawing uses, so a swatch or tone nobody paints with never gets in.

const n = (v) => {
  const s = String(Math.round(v * 10) / 10)
  return s === '-0' ? '0' : s
}

/** the family's colours: base, then its tones */
export const PALETTE = {
  ink: ['#26324A', { light: '#465672' }],
  cream: ['#FBF3E2', { shade: '#E6D8BD' }],
  coral: ['#EB6A50', { shade: '#C44E39', light: '#F49A83' }],
  gold: ['#F2B544', { shade: '#D2922A', light: '#F8D484' }],
  teal: ['#2B8C86', { shade: '#1E6A69', light: '#6DB9AE' }],
  sky: ['#A5D3DD', { shade: '#7DB4C4', light: '#D3EBEE' }],
  blue: ['#3E6FA3', { shade: '#2D527E', light: '#7FA6CB' }],
  plum: ['#7A4B72', { shade: '#5B3556', light: '#A97BA0' }],
  leaf: ['#6E9F54', { shade: '#517C3D', light: '#9CC27E' }],
  wood: ['#B77A47', { shade: '#8E5930', light: '#D6A273' }],
  steel: ['#9AA8B8', { shade: '#74849A', light: '#C9D2DB' }],
  rust: ['#DE8540', { shade: '#BA662A', light: '#EFA867' }],
  brick: ['#C9705A', { shade: '#A55543', light: '#DE9682' }],
  bread: ['#E0A35A', { shade: '#BD7F3B', light: '#F0C68C' }],
  cocoa: ['#6B4636', { shade: '#4D3026', light: '#8E6450' }],
  pink: ['#EFA9A5', { shade: '#D98482' }],
  slate: ['#7F8CA3', { shade: '#626F88', light: '#A6B1C3' }],
}

const round = (d) => d.replace(/-?\d*\.?\d+(?:e-?\d+)?/gi, (m) => n(Number(m)))
const el = (name, paint, attrs) => ({ name, paint, attrs })

/** a path from its data; `paint` is `<swatch>` or `<swatch>.<tone>` */
export const path = (paint, d) => el('path', paint, { d: round(d) })
export const circle = (paint, cx, cy, r) => el('circle', paint, { cx: n(cx), cy: n(cy), r: n(r) })
export const oval = (paint, cx, cy, rx, ry) =>
  el('ellipse', paint, { cx: n(cx), cy: n(cy), rx: n(rx), ry: n(ry) })
export const rect = (paint, x, y, w, h, r = 0) =>
  el('rect', paint, {
    x: n(x),
    y: n(y),
    width: n(w),
    height: n(h),
    ...(r ? { rx: n(r) } : {}),
  })
export const poly = (paint, ...pts) =>
  el('polygon', paint, { points: pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ') })
/** a stroked line, `w` one of the style's weights; `object` names a tube, rope or wire */
export const line = (paint, w, d, object) => ({ ...path(paint, d), stroke: w, object })
export const faint = (opacity, shape) => ({ ...shape, attrs: { ...shape.attrs, opacity } })

/**
 * A smooth outline through points (Catmull-Rom as Béziers); a point with a third value 1 is
 * a corner. `open`: the bare curve, for a stroke.
 */
export function curve(pts, open = false) {
  const c = pts.length
  const at = (i) => (open ? pts[Math.min(c - 1, Math.max(0, i))] : pts[((i % c) + c) % c])
  let d = `M${pts[0][0]} ${pts[0][1]}`
  for (let i = 0; i < (open ? c - 1 : c); i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)]
    const chord = Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
    const handle = (a, b, corner) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      if (corner || !len) return [0, 0]
      return [((b[0] - a[0]) / len) * chord * 0.36, ((b[1] - a[1]) / len) * chord * 0.36]
    }
    const [ax, ay] = handle(p0, p2, p1[2])
    const [bx, by] = handle(p1, p3, p2[2])
    d += `C${p1[0] + ax} ${p1[1] + ay} ${p2[0] - bx} ${p2[1] - by} ${p2[0]} ${p2[1]}`
  }
  return open ? d : `${d}Z`
}
export const blob = (paint, ...pts) => path(paint, curve(pts))

/** a limb: the hull of two circles, tapered, its ends round */
export function limb(paint, x1, y1, r1, x2, y2, r2) {
  const a = Math.atan2(y2 - y1, x2 - x1)
  const b = Math.acos((r1 - r2) / Math.hypot(x2 - x1, y2 - y1))
  const on = (x, y, r, t) => `${x + r * Math.cos(t)} ${y + r * Math.sin(t)}`
  return path(
    paint,
    `M${on(x1, y1, r1, a + b)}A${r1} ${r1} 0 ${b < Math.PI / 2 ? 1 : 0} 1 ${on(x1, y1, r1, a - b)}` +
      `L${on(x2, y2, r2, a - b)}A${r2} ${r2} 0 ${b > Math.PI / 2 ? 1 : 0} 1 ${on(x2, y2, r2, a + b)}Z`,
  )
}

/** a tapering band along points `[x, y, half width]` */
export function band(paint, ...pts) {
  const side = (s) =>
    pts.map(([x, y, w], i) => {
      const [a, b] = [pts[Math.max(0, i - 1)], pts[Math.min(pts.length - 1, i + 1)]]
      const len = Math.hypot(b[0] - a[0], b[1] - a[1])
      return [x - (s * w * (b[1] - a[1])) / len, y + (s * w * (b[0] - a[0])) / len]
    })
  return path(paint, curve([...side(1), ...side(-1).reverse()]))
}

/**
 * One tapering band cut into links that bend at the cuts: `links` are `[paint, from, to]` in
 * points of `pts`. Every link follows the whole band's edges, so at rest no joint shows; a
 * link's ends are round, tucked under its neighbour.
 */
export function chain(pts, ...links) {
  const STEPS = 8
  const last = pts.length - 1
  const at = (t) => {
    const i = Math.min(last - 1, Math.floor(t))
    const u = t - i
    const p = (k) => pts[Math.min(last, Math.max(0, k))]
    return [0, 1, 2].map((a) => {
      const [p0, p1, p2, p3] = [p(i - 1)[a], p(i)[a], p(i + 1)[a], p(i + 2)[a]]
      return (
        0.5 *
        (2 * p1 +
          (p2 - p0) * u +
          (2 * p0 - 5 * p1 + 4 * p2 - p3) * u * u +
          (3 * p1 - p0 - 3 * p2 + p3) * u * u * u)
      )
    })
  }
  const edge = (t, s) => {
    const [x, y, w] = at(t)
    const [a, b] = [at(Math.max(0, t - 0.05)), at(Math.min(last, t + 0.05))]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    return [x - (s * w * (b[1] - a[1])) / len, y + (s * w * (b[0] - a[0])) / len]
  }
  return links.map(([paint, from, to]) => {
    const count = Math.max(2, Math.round((to - from) * STEPS))
    const ts = Array.from({ length: count + 1 }, (_, i) => from + ((to - from) * i) / count)
    const run = (list, s) => list.map((t) => edge(t, s).join(' ')).join('L')
    const cap = (t, end) => `A${at(t)[2]} ${at(t)[2]} 0 0 0 ${end.join(' ')}`
    return path(
      paint,
      `M${run(ts, 1)}${cap(to, edge(to, -1))}L${run([...ts].reverse(), -1)}${cap(from, edge(from, 1))}Z`,
    )
  })
}

/** points turned about a centre: spokes, sails, petals (no asset has a transform) */
export const turn = (deg, cx, cy, pts) => {
  const r = (deg * Math.PI) / 180
  return pts.map(([x, y, ...corner]) => [
    cx + (x - cx) * Math.cos(r) - (y - cy) * Math.sin(r),
    cy + (x - cx) * Math.sin(r) + (y - cy) * Math.cos(r),
    ...corner,
  ])
}

/** paths (no arcs, H or V) turned about a centre */
export const tilt = (deg, cx, cy, shapes) =>
  shapes.map((s) => ({
    ...s,
    attrs: {
      ...s.attrs,
      d: s.attrs.d.replace(/(-?[\d.]+)\s+(-?[\d.]+)/g, (_, x, y) =>
        turn(deg, cx, cy, [[+x, +y]])[0]
          .map(n)
          .join(' '),
      ),
    },
  }))

/** a puff of cloud or smoke: circles `[x, y, r]` of one colour */
export const puff = (paint, ...discs) => discs.map(([x, y, r]) => circle(paint, x, y, r))

const AUTHOR = 'Claude Opus 5.6 medium'
const escape = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;')

/**
 * One subject's file. `roles` names its swatches (`{ primary: 'coral' }`, a colour of the
 * family, or its own `[base, tones]`); a shape paints with a role. `parts` is the draw
 * order: `[bone, ...shapes]`.
 */
export function subject({ roles, parts, W, H, bones, motions, poses = {}, ...meta }) {
  const used = new Map()
  const color = (paint) => {
    const [role, tone] = paint.split('.')
    const [base, tones] = Array.isArray(roles[role]) ? roles[role] : (PALETTE[roles[role]] ?? [])
    const value = tone ? tones?.[tone] : base
    if (!value) throw new Error(`${meta.id}: no colour for ${paint}`)
    const entry = used.get(role) ?? { id: role, color: base, tones: {} }
    if (tone) entry.tones[tone] = value
    used.set(role, entry)
    return value
  }
  const draw = ({ name, paint, attrs, stroke, object }) => {
    const value = color(paint)
    const all = {
      ...attrs,
      ...(stroke
        ? {
            fill: 'none',
            stroke: value,
            'stroke-width': stroke,
            'stroke-linecap': 'round',
            'stroke-linejoin': 'round',
          }
        : { fill: value }),
      'data-gladoffice-swatch': paint,
      ...(object ? { 'data-gladoffice-stroke-object': object } : {}),
    }
    const text = Object.entries(all).map(([k, v]) => `${k}="${v}"`)
    return `    <${name} ${text.join(' ')} />`
  }
  const body = parts.map(
    ([bone, ...shapes]) =>
      `  <g data-gladoffice-bone="${bone}">\n${shapes.flat(3).map(draw).join('\n')}\n  </g>`,
  )
  const json = {
    format: 'glad-svg-asset',
    schema: 1,
    ...meta,
    style: 'flat-cut',
    swatches: [...used.values()].map(({ tones, ...s }) =>
      Object.keys(tones).length ? { ...s, tones } : s,
    ),
    bones,
    poses,
    ...(motions ? { motions } : {}),
    author: AUTHOR,
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">\n` +
    `  <metadata><gladoffice:asset xmlns:gladoffice="https://gladoffice.com/ns/svg-asset/1">${escape(JSON.stringify(json))}</gladoffice:asset></metadata>\n` +
    `${body.join('\n')}\n</svg>\n`
  )
}

/** a bone of a `parts` subject */
export const bone = (parent, x, y, hint) => ({ parent, pivot: [x, y], ...(hint ? { hint } : {}) })

/** a motion with evenly spaced keys: `values` lists each value's stops, a loop's without its end */
export function motion(duration, values, { loop = true, ease } = {}) {
  const count = Math.max(...Object.values(values).map((v) => v.length))
  const keys = Array.from({ length: count }, (_, i) => ({
    time: Math.round((duration * i) / (loop ? count : count - 1)),
    values: Object.fromEntries(
      Object.entries(values).map(([name, stops]) => {
        // a shorter list is stretched over the keys, between its stops in a straight line
        const n = stops.length
        const at = loop ? (i * n) / count : (i * (n - 1)) / (count - 1)
        const k = Math.floor(at)
        const v =
          stops[k] + (stops[loop ? (k + 1) % n : Math.min(k + 1, n - 1)] - stops[k]) * (at - k)
        return [name, Math.round(v * 100) / 100]
      }),
    ),
    ...(ease ? { ease } : {}),
  }))
  return { duration, loop, keys }
}

/** an animal's eye with its glint */
export const eye = (x, y, r) => [
  circle('dark', x, y, r),
  circle('light', x + r * 0.35, y - r * 0.35, r * 0.3),
]
