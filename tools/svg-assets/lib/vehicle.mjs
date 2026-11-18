// SPDX-License-Identifier: Apache-2.0
// vehicle-view (owner, 2026-11-18, the 6.2 school bus drawn in three-quarter view): every
// vehicle is a pure side profile whose wheels are separate round parts turning about the axle,
// so a video can drive it across the frame (docs/spec/svg-asset-library.md).

/** How round a wheel must be (width/height, and its area against the circle's). */
const ROUND = 0.1
/** How far the wheels' ground contacts may differ, and the pivot may sit from the hub (share of the radius). */
const CONTACT = 0.06
const HUB = 0.1

function area(points) {
  let a = 0
  for (let i = 0, j = points.length - 1; i < points.length; j = i++)
    a += points[j][0] * points[i][1] - points[i][0] * points[j][1]
  return Math.abs(a / 2)
}

/** A shape's outer subpath: a ring (outer and inner circle in one path) counts by its rim. */
function rim(points) {
  const cut = (points.starts ?? []).find((i) => i > 0)
  return cut ? points.slice(0, cut) : points
}

/** A wheel bone: an id with the word `wheel`. */
const WHEEL = /(^|-)wheel(-|$)/

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)

export function checkVehicle({ m, shapes, warn, groundLine = true }) {
  if (m.category !== 'vehicles') return
  const problems = []
  const wheels = []
  for (const [id, bone] of Object.entries(m.bones ?? {})) {
    if (!WHEEL.test(id)) continue
    const list = shapes.filter((s) => s.bone === id && s.filled && s.points.length > 2)
    if (!list.length) continue
    const outer = list.reduce((a, b) => (area(rim(b.points)) > area(rim(a.points)) ? b : a))
    const xs = outer.points.map((q) => q[0])
    const ys = outer.points.map((q) => q[1])
    const w = Math.max(...xs) - Math.min(...xs)
    const h = Math.max(...ys) - Math.min(...ys)
    const r = (w + h) / 4
    const cx = (Math.max(...xs) + Math.min(...xs)) / 2
    const cy = (Math.max(...ys) + Math.min(...ys)) / 2
    const round =
      Math.abs(w / h - 1) <= ROUND && Math.abs(area(rim(outer.points)) / (Math.PI * r * r) - 1) <= ROUND
    if (!round) problems.push(`${id} is not round (${w.toFixed(0)} × ${h.toFixed(0)})`)
    if (isPoint(bone?.pivot) && Math.hypot(bone.pivot[0] - cx, bone.pivot[1] - cy) > HUB * r)
      problems.push(`${id} turns about (${bone.pivot.join(', ')}), not its hub (${cx.toFixed(0)}, ${cy.toFixed(0)})`)
    wheels.push({ id, ground: cy + h / 2, r })
  }
  if (groundLine && wheels.length > 1) {
    const lows = wheels.map((x) => x.ground)
    const spread = Math.max(...lows) - Math.min(...lows)
    const r = Math.min(...wheels.map((x) => x.r))
    if (spread > CONTACT * r)
      problems.push(`the wheels stand ${spread.toFixed(0)} units apart in height (a perspective view)`)
  }
  if (problems.length)
    warn(
      'vehicle-view',
      `${problems.join('; ')}: a vehicle is a pure side profile, its wheels round parts on one ground line, each turning about its own hub`,
    )
}
