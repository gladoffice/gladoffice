// SPDX-License-Identifier: Apache-2.0
// Humanoid proportion landmarks (GUIDE-v2, 2026-11-17; docs/spec/svg-asset-library.md, 6):
// shoulder, elbow, wrist, crotch, knee and fingertip heights against the style's row, the wrist
// level with the crotch, the arm against its frame, and stiff arms in the shipped poses. All
// heights are fractions of the standing height H, measured up from the ground, in the setup
// pose with the arms hanging. Warnings for the pilot rounds.

import { applyMatrix, direction } from './geometry.mjs'
import { poseMatrices, poseValues } from './pose.mjs'
import { isSetStyle } from './styles.mjs'

/** Rows: [lo, hi] per landmark; `crotch` is the hip pivot minus 0.03 H. */
const ROWS = {
  realistic: {
    shoulder: [0.79, 0.82],
    elbow: [0.6, 0.64],
    wrist: [0.47, 0.5],
    fingertip: [0.38, 0.41],
    hip: [0.5, 0.53],
    knee: [0.27, 0.3],
  },
  heroic: {
    shoulder: [0.76, 0.8],
    elbow: [0.58, 0.62],
    wrist: [0.45, 0.48],
    fingertip: [0.36, 0.39],
    hip: [0.48, 0.51],
    knee: [0.26, 0.28],
  },
  // Chibi (owner, 2026-11-17): 2-3 heads; the crotch at .25 H (2 heads) to .33 H (3 heads).
  chibi: {
    shoulder: [0.5, 0.65],
    elbow: [0.38, 0.48],
    wrist: [0.25, 0.33],
    fingertip: [0.2, 0.28],
    hip: [0.28, 0.36],
    knee: [0.12, 0.17],
  },
  cartoon: {
    shoulder: [0.55, 0.7],
    elbow: [0.45, 0.55],
    wrist: [0.33, 0.4],
    fingertip: [0.28, 0.34],
    hip: [0.36, 0.43],
    knee: [0.17, 0.22],
  },
}
/** Head height ÷ H per row (owner, 2026-11-17: shaded-game heroic 6-7 heads). */
const HEAD = {
  realistic: [0.125, 0.143],
  heroic: [0.143, 0.167],
  cartoon: [0.22, 0.33],
  chibi: [0.33, 0.5],
}
const HEAD_SLACK = 0.01
const CROTCH_BELOW_HIP = 0.03
const TOLERANCE = 0.03
const TOLERANCE_CARTOON = 0.04
const ARM_FRAME = [0.92, 1.08]

const isPoint = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite)

/** The style row for this asset, or null when the rule does not apply. */
function rowFor(m, headShare) {
  if (isSetStyle(m.style)) return null // set styles have their own proportions (lib/styles.mjs)
  if (/^person-(child|toddler)$/.test(m.size?.class ?? '')) return null
  if (m.style === 'rounded-cartoon') return headShare >= 0.33 ? 'chibi' : 'cartoon'
  // Shaded-game is heroic, 6–7 heads (owner, 2026-11-17); a bigger head is a finding.
  if (m.style === 'shaded-game') return 'heroic'
  return 'realistic'
}

export function checkProportions({ m, shapes, warn }) {
  if (m.rig !== 'humanoid-v1' || typeof m.ground !== 'number' || m.view === 'top') return
  if (/^character-/.test(m.size?.class ?? '')) return // stylised fantasy classes
  const ground = m.ground
  // H runs from the ground to the crown: props and hats on extra bones (x-…) do not count.
  const all = shapes.filter((s) => s.points.length && !(s.bone ?? '').startsWith('x-'))
  if (!all.length) return
  const top = Math.min(...all.flatMap((s) => s.points.map((q) => q[1])))
  const H = ground - top
  const headPts = all.filter((s) => s.bone === 'head').flatMap((s) => s.points)
  if (H <= 0 || !headPts.length) return
  const headShare =
    (Math.max(...headPts.map((q) => q[1])) - Math.min(...headPts.map((q) => q[1]))) / H
  const row = rowFor(m, headShare)
  const B = m.bones ?? {}
  const P = (id) => (isPoint(B[id]?.pivot) ? B[id].pivot : null)
  const up = (y) => (ground - y) / H
  const side = 'r'
  const shoulder = P(`upper-arm-${side}`)
  const elbow = P(`forearm-${side}`)
  const wrist = P(`hand-${side}`)
  const hip = P(`thigh-${side}`)
  const knee = P(`shin-${side}`)
  if (!shoulder || !elbow || !wrist || !hip || !knee) return
  const handPts = all.filter((s) => s.bone === `hand-${side}`).flatMap((s) => s.points)
  const fingertipY = handPts.length ? Math.max(...handPts.map((q) => q[1])) : null
  const crotch = up(hip[1]) - CROTCH_BELOW_HIP
  const measured = {
    shoulder: up(shoulder[1]),
    elbow: up(elbow[1]),
    wrist: up(wrist[1]),
    hip: up(hip[1]),
    knee: up(knee[1]),
    ...(fingertipY === null ? {} : { fingertip: up(fingertipY) }),
  }
  if (row) {
    const tol = row === 'cartoon' || row === 'chibi' ? TOLERANCE_CARTOON : TOLERANCE
    const off = []
    const [hlo, hhi] = HEAD[row]
    if (headShare < hlo - HEAD_SLACK || headShare > hhi + HEAD_SLACK)
      off.push(
        `head ${headShare.toFixed(3)} H, ${(1 / headShare).toFixed(1)} heads (row ${hlo}–${hhi})`,
      )
    for (const [name, [lo, hi]] of Object.entries(ROWS[row])) {
      const v = measured[name]
      if (v === undefined) continue
      const mid = (lo + hi) / 2
      if (Math.abs(v - mid) > tol) off.push(`${name} ${v.toFixed(3)} (row ${lo}–${hi})`)
    }
    const crotchMid = (ROWS[row].hip[0] + ROWS[row].hip[1]) / 2 - CROTCH_BELOW_HIP
    if (Math.abs(crotch - crotchMid) > tol)
      off.push(`crotch ${crotch.toFixed(3)} (row ≈ ${crotchMid.toFixed(3)})`)
    if (off.length)
      warn(
        'landmarks',
        `heights as fractions of H from the ground are off the ${row} row (±${tol} H; head/H ${headShare.toFixed(3)}): ${off.join(', ')}. Fix the frame (legs, shoulders), not only the arm`,
      )
  }
  const stylised = isSetStyle(m.style) // set styles: stylised frames, no wrist-crotch or arm-frame
  if (!stylised && Math.abs(measured.wrist - crotch) > TOLERANCE)
    warn(
      'wrist-crotch',
      `the wrist is at ${measured.wrist.toFixed(3)} H and the crotch at ${crotch.toFixed(3)} H: level within ±${TOLERANCE} H`,
    )
  const len = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
  const frame = ground - crotch * H - shoulder[1]
  const arm = (len(shoulder, elbow) + len(elbow, wrist)) / frame
  if (!stylised && frame > 0 && (arm < ARM_FRAME[0] || arm > ARM_FRAME[1]))
    warn(
      'arm-frame',
      `upper arm + forearm is ${arm.toFixed(2)} × the shoulder-to-crotch height; ${ARM_FRAME[0]}–${ARM_FRAME[1]}`,
    )
  // stiff-arm: in a shipped pose, an upper arm within 10° of horizontal with the elbow bent
  // under 30° reads as a mannequin's arm.
  for (const poseId of Object.keys(m.poses ?? {})) {
    let matrices
    try {
      matrices = poseMatrices(m, poseValues(m, poseId))
    } catch {
      continue
    }
    for (const s of ['l', 'r']) {
      const a = P(`upper-arm-${s}`)
      const b = P(`forearm-${s}`)
      const c = P(`hand-${s}`)
      if (!a || !b || !c || !matrices[`upper-arm-${s}`] || !matrices[`forearm-${s}`]) continue
      const [a1, b1] = [
        applyMatrix(matrices[`upper-arm-${s}`], ...a),
        applyMatrix(matrices[`upper-arm-${s}`], ...b),
      ]
      const [b2, c2] = [
        applyMatrix(matrices[`forearm-${s}`], ...b),
        applyMatrix(matrices[`forearm-${s}`], ...c),
      ]
      const upper = direction(...a1, ...b1)
      const fore = direction(...b2, ...c2)
      const fromHorizontal = Math.min(
        Math.abs(((upper % 180) + 180) % 180),
        180 - Math.abs(((upper % 180) + 180) % 180),
      )
      let bend = Math.abs(fore - upper) % 360
      if (bend > 180) bend = 360 - bend
      if (fromHorizontal <= 10 && bend < 30)
        warn(
          'stiff-arm',
          `in ${poseId}, arm ${s} is straight out (upper arm ${fromHorizontal.toFixed(0)}° from horizontal, elbow bent ${bend.toFixed(0)}°): angle it 15–45° above horizontal and bend the elbow 60–90°`,
        )
    }
  }
}
