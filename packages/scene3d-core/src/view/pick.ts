// SPDX-License-Identifier: Apache-2.0
/**
 * Picking and selection for the view (docs/spec/scene3d.md, The view), without a renderer:
 * a ray through a canvas point against the document's objects gives a node id.
 */
import {
  Box3,
  MathUtils,
  Raycaster,
  Vector2,
  Vector3,
  type Camera,
  type Intersection,
  type Object3D,
} from 'three'

/** the node `object` belongs to: the nearest ancestor (or itself) with our data */
export function nodeIdOf(object: Object3D | null): string | null {
  for (let o = object; o; o = o.parent) {
    // a helper stands for the light or camera it draws
    const helped = o.userData.gdHelperFor as string | undefined
    if (helped) return helped
    const id = idOf(o)
    if (id) return id
  }
  return null
}

const idOf = (o: Object3D) => (o.userData.gd as { id?: string; kind?: string } | undefined)?.id

export function findNode(root: Object3D, id: string): Object3D | undefined {
  let found: Object3D | undefined
  root.traverse((o) => {
    if (!found && idOf(o) === id) found = o
  })
  return found
}

export function lightAndCameraNodes(root: Object3D): Object3D[] {
  const list: Object3D[] = []
  root.traverse((o) => {
    const kind = (o.userData.gd as { kind?: string } | undefined)?.kind
    if (kind === 'light' || kind === 'camera') list.push(o)
  })
  return list
}

/** whether `object` and every ancestor up to `root` are shown */
export function shown(object: Object3D, root: Object3D | null = null): boolean {
  for (let o: Object3D | null = object; o && o !== root; o = o.parent) if (!o.visible) return false
  return true
}

/** the id of the nearest hit that is shown and belongs to a node */
export function pickId(hits: Intersection[]): string | null {
  for (const hit of hits) {
    if (!shown(hit.object)) continue
    const id = nodeIdOf(hit.object)
    if (id) return id
  }
  return null
}

/** the id of the nearest node under the canvas point (`x`, `y` in CSS pixels) */
export function pickAt(
  camera: Camera,
  targets: Object3D[],
  x: number,
  y: number,
  width: number,
  height: number,
): string | null {
  if (width <= 0 || height <= 0) return null
  const ray = new Raycaster()
  ray.params.Line = { threshold: 0.05 }
  ray.setFromCamera(new Vector2((x / width) * 2 - 1, -(y / height) * 2 + 1), camera)
  return pickId(ray.intersectObjects(targets, true))
}

/** what a new selection adds and removes, in order, each once */
export function selectionChange(
  current: readonly string[],
  next: readonly string[],
): { add: string[]; remove: string[]; ids: string[] } {
  const ids = [...new Set(next)]
  return {
    ids,
    add: ids.filter((id) => !current.includes(id)),
    remove: current.filter((id) => !ids.includes(id)),
  }
}

/**
 * The view's centre on the ground: where the camera's centre ray meets y = 0. A camera that
 * looks level or upwards never meets it: then the point under `fallback` (the orbit target),
 * else under the camera.
 */
export function groundCenterOf(camera: Camera, fallback?: Vector3): [number, number, number] {
  camera.updateMatrixWorld()
  const origin = camera.getWorldPosition(new Vector3())
  const direction = camera.getWorldDirection(new Vector3())
  if (direction.y < -1e-6) {
    const t = -origin.y / direction.y
    if (t > 0) return [origin.x + direction.x * t, 0, origin.z + direction.z * t]
  }
  const under = fallback ?? origin
  return [under.x, 0, under.z]
}

/**
 * The box a view frames for `objects`: their own boxes; an object with none (a light, a
 * camera) by its place, so Frame selection and Add bring it into view. `model`, the whole
 * scene, never counts by its place: a scene of lights alone stays empty.
 */
export function frameBox(objects: readonly Object3D[], model: Object3D): Box3 {
  const box = new Box3()
  for (const o of objects) {
    const own = new Box3().expandByObject(o)
    if (own.isEmpty() && o !== model) own.expandByPoint(o.getWorldPosition(new Vector3()))
    box.union(own)
  }
  return box
}

/** the gap between a new object and the one it goes beside, in metres */
const BESIDE_GAP = 0.1
/** objects this near only touch */
const TOUCH = 1e-3

/**
 * Where on x `added`, an object at the top of `scene`, goes to stand clear of the others: right
 * of every one it would meet; null where it is clear already. Lights and cameras have no box,
 * and what it only touches (the floor it stands on, flat or thick) is not avoided.
 */
export function besideOthers(added: Object3D, scene: Object3D): number | null {
  const own = new Box3().setFromObject(added)
  if (own.isEmpty()) return null
  const boxes = scene.children
    .filter((o) => o !== added)
    .map((o) => new Box3().setFromObject(o).expandByScalar(-TOUCH))
    .filter((box) => !box.isEmpty())
  const here = own.clone()
  for (;;) {
    const met = boxes.find((box) => box.intersectsBox(here))
    if (!met) break
    here.translate(new Vector3(met.max.x + TOUCH + BESIDE_GAP - here.min.x, 0, 0))
  }
  const x = here.min.x - own.min.x
  return x > 0 ? added.position.x + x : null
}

/** room around a framed object: its sphere fills about three quarters of the shorter side */
const FRAME_MARGIN = 1.3

/**
 * How far the editor's camera stands from a framed sphere of `radius`: the sphere fits the
 * narrower field of view (`fov` vertical, in degrees, at `aspect`) with room to spare.
 */
export function frameDistance(radius: number, fov: number, aspect: number): number {
  const vertical = MathUtils.degToRad(fov)
  const horizontal = 2 * Math.atan(Math.tan(vertical / 2) * (aspect > 0 ? aspect : 1))
  return (radius / Math.sin(Math.min(vertical, horizontal) / 2)) * FRAME_MARGIN
}
