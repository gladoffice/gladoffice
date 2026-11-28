// SPDX-License-Identifier: Apache-2.0
import { Box3, MathUtils, Matrix4, Vector3, type Object3D } from 'three'
import type { Transform } from '@gladoffice/scene3d-core/view'
import {
  setFlyThrough,
  setFlyThroughStop,
  flyThroughOf,
  type FlyThroughTarget,
} from '../../../fly-through/edit'
import { spaceUnitPx } from '../../../fly-through/space/planes'
import { SPACE_FOV } from '../../../fly-through/space/resolve'
import type { TrackStop } from '../../../fly-through/track'
import { placeMatrix } from '../../../fly-through/view'
import type { editor } from '../../../store/editorStore.svelte'
import type { SpacePose, SpaceView } from '../../../types-fly-through-space'

export type OrbitSelection = { kind: 'board' | 'object'; id: string }

type Frame = { width: number; height: number }

export function boardSize(frame: Frame): Frame {
  const unit = spaceUnitPx(frame)
  return { width: frame.width / unit, height: frame.height / unit }
}

/** A three-quarter view wide enough for the corners of every board, at the viewport's aspect. */
export function fitOrbit(
  boards: readonly SpacePose[],
  frame: Frame,
  aspect: number,
): Required<Pick<SpaceView, 'eye' | 'target' | 'fov'>> {
  const { width, height } = boardSize(frame)
  const plane = new Box3(
    new Vector3(-width / 2, -height / 2, 0),
    new Vector3(width / 2, height / 2, 0),
  )
  const bounds = new Box3()
  const matrix = new Matrix4()
  for (const board of boards) {
    bounds.union(plane.clone().applyMatrix4(matrix.fromArray(placeMatrix(board))))
  }
  const center = bounds.getCenter(new Vector3())
  const radius = boards.length ? bounds.getSize(new Vector3()).length() / 2 : height / 2
  const halfFov = MathUtils.degToRad(SPACE_FOV / 2)
  const limit = Math.min(halfFov, Math.atan(Math.tan(halfFov) * aspect))
  const distance = (radius * 1.15) / Math.sin(limit)
  const eye = new Vector3(1, 0.45, 0.8).setLength(distance).add(center)
  return { eye: eye.toArray(), target: center.toArray(), fov: SPACE_FOV }
}

export function placeOrbitPose(object: Object3D, pose: SpacePose): void {
  const [x, y, z] = pose.turn ?? [0, 0, 0]
  object.position.set(...pose.at)
  // Three's intrinsic ZYX has the same order as the space's fixed-axis X, Y, Z.
  object.rotation.set(MathUtils.degToRad(x), MathUtils.degToRad(y), MathUtils.degToRad(z), 'ZYX')
  object.scale.setScalar(pose.scale ?? 1)
  object.updateMatrix()
}

export function poseFromTransform(transform: Transform, startScale: number): Required<SpacePose> {
  // An axis handle changes just that component. Apply its change uniformly.
  const scale = transform.scale.reduce((a, b) =>
    Math.abs(a - startScale) >= Math.abs(b - startScale) ? a : b,
  )
  return {
    at: transform.position,
    turn: transform.rotation,
    scale: MathUtils.clamp(scale, 0.01, 100),
  }
}

/** A release is one document edit. An object keeps the motion already assigned to this stop. */
export function commitOrbitPose(
  store: Pick<typeof editor, 'mapDocument'>,
  target: FlyThroughTarget,
  selected: OrbitSelection,
  stop: Pick<TrackStop, 'id' | 'index'>,
  pose: SpacePose,
): void {
  store.mapDocument((doc) => {
    if (selected.kind === 'board') {
      setFlyThroughStop(doc, selected.id, { board: pose }, target)
      return
    }
    const flyThrough = flyThroughOf(doc, target)
    if (flyThrough?.kind !== 'space') return
    const objects = flyThrough.objects?.map((object) => {
      if (object.id !== selected.id) return object
      const poses = { ...object.poses }
      if (stop.index === 0) {
        delete poses[stop.id]
        return { ...object, pose, poses }
      }
      poses[stop.id] = { ...poses[stop.id], ...pose }
      return { ...object, poses }
    })
    setFlyThrough(doc, { ...flyThrough, objects }, target)
  })
}
