// SPDX-License-Identifier: Apache-2.0
// Writes an asset in a standard pose (docs/spec/svg-asset-library.md, 6, Poses) so the
// drawer can look at its joints: every bone group gets the matrix that carries its bone
// from the setup pose to the pose, down the chain.

import { IDENTITY, multiply, rotateAbout, translate } from './geometry.mjs'
import { groundShift } from './joints.mjs'
import { RIGS, boneTree } from './rig.mjs'

/** `{ 'thigh-*': v }` → `{ 'thigh-l': v, 'thigh-r': v }`. */
const sides = (values) =>
  Object.fromEntries(
    Object.entries(values).flatMap(([id, deg]) =>
      id.endsWith('-*') ? ['l', 'r'].map((s) => [id.replace('*', s), deg]) : [[id, deg]],
    ),
  )
/**
 * The range-of-motion sweep (docs/spec/svg-asset-library.md, 6, Range of motion): one
 * extreme of each joint's range, both sides at once. Not a shippable pose; `--pose sweep`
 * and the `rom-sweep` check use it.
 */
export const SWEEP = {
  'humanoid-v1': {
    views: ['side', 'front', 'three-quarter'],
    bones: sides({
      'thigh-*': -60,
      'shin-*': 100,
      'foot-*': -30,
      'upper-arm-*': -120,
      'forearm-*': -90,
      'hand-*': 30,
      spine: -10,
      head: -30,
    }),
  },
  'quadruped-v1': {
    views: ['side'],
    bones: sides({
      'upper-front-*': -30,
      'lower-front-*': 62,
      'paw-front-*': -30,
      'upper-hind-*': -30,
      'lower-hind-*': 62,
      'paw-hind-*': -30,
      neck: -40,
      'tail-1': 30,
      'tail-2': 30,
    }),
  },
}

/** The standard pose and whether it is for the asset's view (a pose lists its `views`). */
const standardPose = (meta, poseId) =>
  poseId === 'sweep' ? SWEEP[meta.rig] : RIGS[meta.rig]?.poses?.[poseId]
const forView = (standard, view) => !standard?.views || standard.views.includes(view)

/**
 * The poses this asset may be posed in for review: the ones it ships (`poses`) whose views
 * include its view. Never a default the asset does not declare: a front view posed with
 * side-view walk keys shows false crossed legs (joint audit, 2026-11-19).
 */
export function posesFor(meta) {
  return Object.keys(meta.poses ?? {}).filter((poseId) => {
    const standard = poseId !== 'sweep' && standardPose(meta, poseId)
    return Boolean(standard) && forView(standard, meta.view)
  })
}

/**
 * The pose's rotations for this asset: the rig's values, then the asset's overrides.
 * Throws when the rig has no such pose or the pose's views leave out the asset's view.
 */
export function poseValues(meta, poseId) {
  const rig = RIGS[meta.rig]
  const standard = standardPose(meta, poseId)
  if (rig && !standard) throw new Error(`${poseId} is not a pose of ${meta.rig}`)
  if (standard && !forView(standard, meta.view))
    throw new Error(
      `${poseId} is not for the ${meta.view} view of ${meta.rig} (it is for ${standard.views.join(', ')})`,
    )
  const base = standard
    ? { ...(meta.view === 'front' && standard.bonesFront ? standard.bonesFront : standard.bones) }
    : {}
  for (const key of ['hips.x', 'hips.y', 'body.x', 'body.y'])
    if (standard && key in standard) base[key] = standard[key]
  return { ...base, ...(meta.poses?.[poseId] ?? {}) }
}

/** The matrix of each bone in a pose: D = D(parent) · rotation about its own pivot. */
export function poseMatrices(meta, values) {
  const tree = boneTree(meta)
  const ground = typeof meta.ground === 'number' ? meta.ground : null
  const out = {}
  const visit = (id) => {
    if (out[id]) return out[id]
    const b = tree[id]
    let m = b.parent && tree[b.parent] ? visit(b.parent) : IDENTITY
    const shift = values[`${id}.x`]
    const lift = values[`${id}.y`]
    if ((typeof shift === 'number' || typeof lift === 'number') && ground !== null) {
      const leg = ground - b.pivot[1]
      m = multiply(m, translate((shift ?? 0) * leg, (lift ?? 0) * leg))
    }
    const deg = values[id]
    if (typeof deg === 'number' && deg !== 0)
      m = multiply(m, rotateAbout(deg, b.pivot[0], b.pivot[1]))
    out[id] = m
    return m
  }
  for (const id of Object.keys(tree)) visit(id)
  return out
}

const fmt = (n) => String(Math.round(n * 10000) / 10000)

/**
 * The asset's text with each bone group transformed into the pose; with the asset's
 * `shapes` (from the check), the pose stands on the ground on its lowest foot, as the
 * motion library plants it.
 */
export function posedSvg(text, meta, poseId, shapes = null) {
  let matrices = poseMatrices(meta, poseValues(meta, poseId))
  const shift = shapes ? groundShift(meta, matrices, shapes) : null
  if (shift)
    matrices = Object.fromEntries(
      Object.entries(matrices).map(([id, m]) => [id, multiply(translate(0, shift), m)]),
    )
  return withMatrices(text, matrices)
}

/** The asset's text with each bone group that moves given its matrix as a transform. */
export function withMatrices(text, matrices) {
  return text.replace(
    /<g(\s[^>]*?)data-gladoffice-bone="([^"]+)"([^>]*)>/g,
    (whole, before, bone, after) => {
      const m = matrices[bone]
      if (!m) return whole
      return `<g${before}data-gladoffice-bone="${bone}"${after} transform="matrix(${m.map(fmt).join(' ')})">`
    },
  )
}
