// SPDX-License-Identifier: Apache-2.0
// A model's meshes flying apart and back (docs/spec/slides-stage.md, 3.2 `burst` and 9.4):
// each mesh along its centre's direction from the model's middle, turned about its own centre
// by a seeded amount. three.js: loaded with `./webgl` only.
import { Box3, Matrix4, Quaternion, Vector3, type Mesh, type Object3D } from 'three'
import { BURST_DISTANCE, burstTurns } from '../model/motion'

/** a mesh's place before the burst, and where the burst takes it (in its parent's space) */
export interface Part {
  mesh: Object3D
  position: Vector3
  quaternion: Quaternion
  /** its geometry's centre in its parent's space */
  centre: Vector3
  /** the flight at the burst's peak, in its parent's space */
  away: Vector3
  turn: Quaternion
}

/** the meshes of a loaded model as burst parts (`bounds` the model's sphere) */
export function partsOf(
  object: Object3D,
  bounds: { center: [number, number, number]; radius: number },
  seed: number,
): Part[] {
  object.updateMatrixWorld(true)
  const meshes: Mesh[] = []
  object.traverse((node) => {
    if ((node as Mesh).isMesh) meshes.push(node as Mesh)
  })
  const turns = burstTurns(seed, meshes.length)
  const middle = new Vector3(...bounds.center)
  return meshes.map((mesh, i) => {
    const toParent = new Matrix4().copy(mesh.parent?.matrixWorld ?? new Matrix4()).invert()
    const world = new Box3().setFromObject(mesh).getCenter(new Vector3())
    let direction = world.clone().sub(middle)
    if (direction.lengthSq() < 1e-12) direction = new Vector3(...turns[i]!.axis)
    direction.normalize().multiplyScalar(BURST_DISTANCE * bounds.radius)
    // a direction (no translation) into the parent's space
    const away = world.clone().add(direction).applyMatrix4(toParent)
    const centre = world.applyMatrix4(toParent)
    const { axis, angle } = turns[i]!
    return {
      mesh,
      position: mesh.position.clone(),
      quaternion: mesh.quaternion.clone(),
      centre,
      away: away.sub(centre),
      turn: new Quaternion().setFromAxisAngle(new Vector3(...axis), (angle * Math.PI) / 180),
    }
  })
}

const IDENTITY = new Quaternion()
const step = new Quaternion()

/** the parts at a burst of 0 (together) … 1 (flown apart, turned) */
export function burstParts(parts: readonly Part[], burst: number): void {
  for (const part of parts) {
    // turned by the burst about its own centre, then flown out along its direction
    step.slerpQuaternions(IDENTITY, part.turn, burst)
    part.mesh.quaternion.copy(step).multiply(part.quaternion)
    part.mesh.position
      .copy(part.position)
      .sub(part.centre)
      .applyQuaternion(step)
      .add(part.centre)
      .addScaledVector(part.away, burst)
  }
}
