// SPDX-License-Identifier: Apache-2.0
/**
 * `checkScene` (docs/spec/scene3d.md, AI and outside agents): what a model should look at
 * after a batch. Kept small: objects below the ground or floating with nothing under them,
 * identical objects stacked in one place, no light, no camera, and a scene heavy for the editor.
 */
import { Box3, type Object3D } from 'three'
import type { SceneDoc } from '../doc/doc'
import { dataOf } from '../doc/nodes'
import { triangles } from '../io/stats'

export type SceneIssueCode =
  'below_ground' | 'floating' | 'overlap' | 'no_light' | 'no_camera' | 'triangles'

export interface SceneIssue {
  code: SceneIssueCode
  level: 'error' | 'warning' | 'info'
  message: string
  /** the node it is about */
  id?: string
  /** the nodes it is about, when several */
  ids?: string[]
}

export const SCENE_CHECKS: readonly SceneIssueCode[] = [
  'below_ground',
  'floating',
  'overlap',
  'no_light',
  'no_camera',
  'triangles',
]

/** past this many triangles the editor gets slow on an ordinary laptop */
export const HEAVY_TRIANGLES = 1_000_000
/** metres an object may sink into the ground before it is reported */
const GROUND_SLACK = 0.01

const SOLID = new Set(['primitive', 'recipe', 'model'])
const mm = (n: number) => Math.round(n * 1000)

export function checkScene(doc: SceneDoc): SceneIssue[] {
  const issues: SceneIssue[] = []
  doc.root.updateMatrixWorld(true)
  const solids: Object3D[] = []
  let lights = 0
  let cameras = 0
  const walk = (o: Object3D, shown: boolean) => {
    const gd = dataOf(o)
    const visible = shown && o.visible
    if (gd?.kind === 'light') lights++
    if (gd?.kind === 'camera') cameras++
    if (gd && SOLID.has(gd.kind)) {
      if (visible) solids.push(o)
      return
    }
    for (const child of o.children) walk(child, visible)
  }
  walk(doc.root, true)

  const name = (o: Object3D) => `${dataOf(o)!.id}${o.name ? ` "${o.name}"` : ''}`
  for (const o of solids) {
    const box = new Box3().setFromObject(o)
    if (box.isEmpty() || box.min.y >= -GROUND_SLACK) continue
    issues.push({
      code: 'below_ground',
      level: 'warning',
      id: dataOf(o)!.id,
      message: `${name(o)} goes ${(-box.min.y).toFixed(2)} m below the ground (y = 0); raise it or check its position`,
    })
  }

  // floating: nothing under an object's bottom, by world bounds (a primitive's position is
  // its bottom centre, so one placed by its centre floats)
  const boxes = solids.map((o) => [o, new Box3().setFromObject(o)] as const)
  for (const [o, box] of boxes) {
    if (box.isEmpty()) continue
    const bottom = box.min.y
    let under = 0
    let resting = bottom <= GROUND_SLACK
    for (const [other, b] of boxes) {
      if (resting) break
      if (other === o || b.isEmpty()) continue
      const overlaps =
        b.min.x < box.max.x && b.max.x > box.min.x && b.min.z < box.max.z && b.max.z > box.min.z
      if (!overlaps) continue
      if (b.min.y <= bottom + GROUND_SLACK && b.max.y >= bottom - GROUND_SLACK) resting = true
      else if (b.max.y < bottom) under = Math.max(under, b.max.y)
    }
    if (resting) continue
    issues.push({
      code: 'floating',
      level: 'warning',
      id: dataOf(o)!.id,
      message: `${name(o)} floats ${(bottom - under).toFixed(2)} m above what is under it (y = ${under.toFixed(2)}); to rest it there, lower it by that (a primitive's position is its bottom centre)`,
    })
  }

  const same = new Map<string, Object3D[]>()
  for (const o of solids) {
    const gd = dataOf(o)!
    const key = JSON.stringify([
      gd.kind,
      gd.shape,
      gd.recipe?.name,
      gd.params,
      gd.kind === 'model' ? o.name : '',
      o.matrixWorld.elements.map(mm),
    ])
    same.set(key, [...(same.get(key) ?? []), o])
  }
  for (const group of same.values())
    if (group.length > 1)
      issues.push({
        code: 'overlap',
        level: 'warning',
        ids: group.map((o) => dataOf(o)!.id),
        message: `${group.map(name).join(', ')} are the same object in the same place; move or remove the copies`,
      })

  if (!lights)
    issues.push({
      code: 'no_light',
      level: 'warning',
      message: 'the scene has no light: an image is lit by the neutral light rig; add a light',
    })
  if (!cameras)
    issues.push({
      code: 'no_camera',
      level: 'info',
      message: 'the scene has no camera: an image is rendered from the current view',
    })
  const count = triangles(doc.root)
  if (count > HEAVY_TRIANGLES)
    issues.push({
      code: 'triangles',
      level: 'warning',
      message: `${count.toLocaleString('en')} triangles, over ${HEAVY_TRIANGLES.toLocaleString('en')}: the editor gets slow; fewer segments or simpler models`,
    })
  return issues
}
