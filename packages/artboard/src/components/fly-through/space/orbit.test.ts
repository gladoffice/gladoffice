// SPDX-License-Identifier: Apache-2.0
import { Matrix4, Object3D, PerspectiveCamera, Vector3 } from 'three'
import { expect, it } from 'vitest'
import { flyThroughTrack } from '../../../fly-through/track'
import { spaceShot } from '../../../fly-through/space/planes'
import { placeMatrix } from '../../../fly-through/view'
import { editor } from '../../../store/editorStore.svelte'
import type { SpacePose } from '../../../types-fly-through-space'
import { createDocument, createPage } from '../../../utils/factory'
import { boardSize, commitOrbitPose, fitOrbit, placeOrbitPose, poseFromTransform } from './orbit'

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
