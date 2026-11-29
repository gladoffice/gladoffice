// SPDX-License-Identifier: Apache-2.0
import { MathUtils, Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import type { Transform } from '@gladoffice/scene3d-core/view'
import { expect, it } from 'vitest'
import { flyThroughTrack } from '../../../fly-through/track'
import { spaceShot } from '../../../fly-through/space/planes'
import { resolveSpace } from '../../../fly-through/space/resolve'
import { placeMatrix, viewMatrix } from '../../../fly-through/view'
import { editor } from '../../../store/editorStore.svelte'
import type { SpacePose, SpaceView, Vec3 } from '../../../types-fly-through-space'
import { createDocument, createPage } from '../../../utils/factory'
import {
  boardSize,
  cameraUp,
  commitOrbitPose,
  commitOrbitView,
  fitOrbit,
  placeOrbitCamera,
  placeOrbitPose,
  poseFromTransform,
  viewFromTransform,
} from './orbit'

const frame = { width: 1280, height: 720 }

it('a dragged board writes its place, turn and scale, one undo step', () => {
  const page = createPage()
  const before: SpacePose = { at: [30, 50, -80], turn: [-15, 25, 60], scale: 2 }
  editor.loadDoc({
    ...createDocument(frame),
    kind: 'deck',
    pages: [page],
    flyThrough: { kind: 'space', stops: { [page.id]: { board: before, duration: 1500 } } },
  })
  const history = editor.past.length
  const position = new Object3D()
  placeOrbitPose(position, before)
  position.matrix.elements.forEach((value, i) => expect(value).toBeCloseTo(placeMatrix(before)[i]!))

  const transform = {
    position: [100, 200, -300],
    rotation: [22, -34, 65],
    scale: [2, 3.5, 2],
  } as const
  const pose = poseFromTransform(
    {
      position: [...transform.position],
      rotation: [...transform.rotation],
      scale: [...transform.scale],
    },
    before.scale!,
  )
  const id = page.id
  commitOrbitPose(editor, {}, { kind: 'board', id }, { id, index: 0 }, pose)
  expect(editor.past).toHaveLength(history + 1)
  const entry = editor.doc.flyThrough?.stops?.[id]
  expect(entry).toEqual({
    duration: 1500,
    board: { at: [100, 200, -300], turn: [22, -34, 65], scale: 3.5 },
  })

  placeOrbitPose(position, entry!.board!)
  const recovered = position.rotation
    .toArray()
    .slice(0, 3)
    .map((radians) => (Number(radians) * 180) / Math.PI)
  recovered.forEach((degrees, i) => expect(degrees).toBeCloseTo(transform.rotation[i]!))
  expect(position.scale.toArray()).toEqual([3.5, 3.5, 3.5])
  editor.undo()
  expect(editor.past).toHaveLength(history)
  expect(editor.doc.flyThrough?.stops?.[id]?.board).toEqual(before)
})

function readTransform(pivot: Object3D): Transform {
  const { x, y, z } = pivot.rotation
  return {
    position: pivot.position.toArray(),
    rotation: [MathUtils.radToDeg(x), MathUtils.radToDeg(y), MathUtils.radToDeg(z)],
    scale: pivot.scale.toArray(),
  }
}

it('the camera gizmo stands at the eye and looks down the view, roll included', () => {
  const view: Required<SpaceView> = {
    eye: [120, -50, 600],
    target: [15, 80, -200],
    fov: 53,
    roll: 32,
  }
  const up: Vec3 = [0, 1, 1]
  const pivot = new Object3D()
  pivot.scale.setScalar(2)
  placeOrbitCamera(pivot, view, up)
  pivot.updateMatrixWorld()
  const world = new Matrix4().fromArray(viewMatrix(view.eye, view.target, up, view.roll)).invert()
  pivot.position.toArray().forEach((value, i) => expect(value).toBeCloseTo(view.eye[i]!))
  expect(pivot.scale.toArray()).toEqual([1, 1, 1])
  pivot.matrixWorld.elements.forEach((value, i) => expect(value).toBeCloseTo(world.elements[i]!))
  const forward = new Vector3(...view.target).sub(pivot.position).normalize()
  const rolledUp = new Vector3().setFromMatrixColumn(world, 1)
  expect(new Vector3(0, 0, -1).applyQuaternion(pivot.quaternion).distanceTo(forward)).toBeCloseTo(0)
  expect(new Vector3(0, 1, 0).applyQuaternion(pivot.quaternion).distanceTo(rolledUp)).toBeCloseTo(0)
})

it('a moved camera keeps its line of sight: eye and target move together, one undo step', () => {
  const page = createPage()
  const { id } = page
  const before = { board: { at: [30, 50, -80], turn: [-15, 25, 60], scale: 2 } satisfies SpacePose }
  editor.loadDoc({
    ...createDocument(frame),
    kind: 'deck',
    pages: [page],
    flyThrough: { kind: 'space', stops: { [id]: before } },
  })
  const own = editor.doc.flyThrough!.stops![id]!
  const [resolved] = resolveSpace([own])
  const { view, up } = resolved!
  const pivot = new Object3D()
  placeOrbitCamera(pivot, view, up)
  const delta = new Vector3(100, -200, 300)
  const eye = new Vector3(...view.eye).add(delta)
  const target = new Vector3(...view.target).add(delta)
  const transform = { ...readTransform(pivot), position: eye.toArray() }
  const moved = viewFromTransform(transform, view, cameraUp(own, resolved!), pivot.rotation.order)

  const history = editor.past.length
  commitOrbitView(editor, {}, id, moved)
  const entry = editor.doc.flyThrough?.stops?.[id]?.view
  expect(entry?.eye).toEqual(eye.toArray())
  entry!.target.forEach((value, i) => expect(value).toBeCloseTo(target.getComponent(i)))
  expect(entry?.fov).toBe(view.fov)
  expect(entry?.roll).toBeCloseTo(view.roll)
  expect(editor.past).toHaveLength(history + 1)
  editor.undo()
  expect(editor.past).toHaveLength(history)
  expect(editor.doc.flyThrough?.stops?.[id]).toEqual(before)
  expect(editor.doc.flyThrough?.stops?.[id]?.view).toBeUndefined()
})

it('a turned camera keeps its eye and distance and writes its roll', () => {
  const own = { board: { at: [30, 50, -80], turn: [20, -35, 55] } satisfies SpacePose }
  const inherited = {}
  const [board, next] = resolveSpace([own, inherited])
  const worldUp: Vec3 = [0, 1, 0]
  expect(next!.up).not.toEqual(worldUp)

  const turn = new Object3D()
  turn.rotation.set(0.25, -0.4, 0.65, 'YZX')
  for (const [stop, resolved, expectedUp] of [
    [own, board!, board!.up],
    [inherited, next!, worldUp],
  ] as const) {
    const { view, up } = resolved
    const pivot = new Object3D()
    pivot.rotation.order = 'YZX'
    placeOrbitCamera(pivot, view, up)
    pivot.quaternion.multiply(turn.quaternion)
    pivot.updateMatrixWorld()
    const referenceUp = cameraUp(stop, resolved)
    expect(referenceUp).toEqual(expectedUp)
    const rotated = viewFromTransform(readTransform(pivot), view, referenceUp, pivot.rotation.order)
    expect(pivot.rotation.order).toBe('YZX')
    rotated.eye.forEach((value, i) => expect(value).toBeCloseTo(view.eye[i]!))
    const offset = new Vector3(...rotated.target).sub(pivot.position)
    expect(offset.length()).toBeCloseTo(new Vector3(...view.target).distanceTo(pivot.position))
    const forward = new Vector3(0, 0, -1).applyQuaternion(pivot.quaternion)
    expect(offset.normalize().distanceTo(forward)).toBeCloseTo(0)
    expect(rotated.roll).not.toBeCloseTo(view.roll)
    const world = new Matrix4()
      .fromArray(viewMatrix(rotated.eye, rotated.target, expectedUp, rotated.roll))
      .invert()
    world.elements.forEach((value, i) => expect(value).toBeCloseTo(pivot.matrixWorld.elements[i]!))
  }
})

it('the orbit view starts framed on every board', () => {
  const track = flyThroughTrack(
    {
      kind: 'space',
      stops: {
        b: { board: { at: [3600, 480, -1800], turn: [55, 45, 70], scale: 2 } },
        d: { board: { at: [-4250, -850, -2500], turn: [10, -30, 0], scale: 0.75 } },
      },
    },
    ['a', 'b', 'c', 'd'].map((id) => ({ id })),
    frame,
  )
  const boards = spaceShot(track, 0).stops.map((stop) => stop.board)
  const { width, height } = boardSize(frame)
  expect(height).toBe(1080)
  expect(width / height).toBe(frame.width / frame.height)

  for (const aspect of [0.55, 16 / 9, 3]) {
    const { eye, target, fov } = fitOrbit(boards, frame, aspect)
    const camera = new PerspectiveCamera(fov, aspect, 1, 4_000_000)
    camera.position.set(...eye)
    camera.lookAt(...target)
    camera.updateMatrixWorld()
    for (const board of boards) {
      const matrix = new Matrix4().fromArray(placeMatrix(board))
      for (const x of [-width / 2, width / 2])
        for (const y of [-height / 2, height / 2]) {
          const point = new Vector3(x, y, 0).applyMatrix4(matrix).project(camera)
          expect(Math.abs(point.x)).toBeLessThan(0.96)
          expect(Math.abs(point.y)).toBeLessThan(0.96)
          expect(Math.abs(point.z)).toBeLessThan(1)
        }
    }
  }
})
