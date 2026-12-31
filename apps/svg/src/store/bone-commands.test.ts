// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { boneWorldMatrices, setupPose } from '../bones/pose'
import {
  bone,
  boneTrack,
  expectPoint,
  group,
  makeProject,
  rect,
  rotateAbout,
} from '../bones/testing'
import { applyMatrix, getNodeWorldMatrix } from '../model/geometry'
import type { BoneId, Project, Vec2 } from '../model/types'
import {
  addBoneByDrag,
  addIkToBone,
  deleteBone,
  editBone,
  moveBonePivot,
  rotateBoneToward,
  setNodesBone,
} from './bone-actions'
import {
  AddBoneCommand,
  AddIkCommand,
  AttachNodesCommand,
  DetachNodesCommand,
  FlipIkBendCommand,
  MoveBoneCommand,
  RemoveBoneCommand,
  RemoveIkCommand,
  RenameBoneCommand,
  ReparentBoneCommand,
  SetBoneSetupCommand,
} from './bone-commands'
import type { Command } from './commands'
import { forAll, SetNodePropsCommand } from './commands'
import { copySelection, pasteClipboard } from './clipboard'
import { Editor } from './editor.svelte'
import { enterMode } from './mode'
import { RemoveNodesCommand } from './structure-commands'
import {
  MoveKeyframesCommand,
  RemoveKeyframesCommand,
  SetKeyframeCommand,
  SetKeyframeEasingCommand,
} from './track-commands'
import { PasteKeyframesCommand } from './timeline-commands'

const corner = { x: 0, y: 0 }

/** arm (root, pivot 100,100, length 50) → hand (at the arm's tip, length 20); a part on each. */
function rig(extra: Partial<Parameters<typeof makeProject>[0]> = {}): Project {
  return makeProject({
    bones: [bone('arm', null, 100, 100, 0, 50), bone('hand', 'arm', 50, 0, 0, 20)],
    nodes: [rect('upper', { x: 100, y: 90 }, 'arm'), rect('palm', { x: 150, y: 95 }, 'hand')],
    ...extra,
  })
}

function boneOrigin(project: Project, id: BoneId): Vec2 {
  return applyMatrix(boneWorldMatrices(project, setupPose(project)).get(id)!, corner)
}

function nodePoint(project: Project, id: string, point: Vec2 = corner): Vec2 {
  return applyMatrix(getNodeWorldMatrix(project, id), point)
}

let editor = new Editor()

function load(project: Project, mode: 'design' | 'animate' = 'design'): void {
  editor = new Editor()
  editor.document.replaceProject(project, true)
  enterMode(editor, mode)
}

describe('bone commands', () => {
  beforeEach(() => load(rig()))

  it('rotating a bone in Design mode carries its parts and children in one undo step', () => {
    const before = editor.document.project
    rotateBoneToward(editor, 'arm', { x: 100, y: 180 }, { mergeKey: 'drag' })
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 }, { mergeKey: 'drag' })
    const after = editor.document.project
    expect(after.bones!.arm.rotation).toBeCloseTo(90, 9)
    expectPoint(boneOrigin(after, 'hand'), { x: 100, y: 150 })
    expectPoint(
      nodePoint(after, 'upper'),
      rotateAbout(nodePoint(before, 'upper'), { x: 100, y: 100 }, 90),
    )
    expectPoint(
      nodePoint(after, 'palm'),
      rotateAbout(nodePoint(before, 'palm'), { x: 100, y: 100 }, 90),
    )
    // In the new setup pose nothing is displaced: the canvas shows the stored transforms.
    expect(editor.displayProject.nodes.upper.transform).toEqual(after.nodes.upper.transform)

    editor.document.undo()
    expect(editor.document.project).toBe(before)
    expect(editor.document.canUndo()).toBe(false)
    editor.document.redo()
    expect(editor.document.project).toBe(after)
  })

  it('Alt-dragging a bone in Design mode leaves parts and children in place', () => {
    const before = editor.document.project
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 }, { carry: false })
    const after = editor.document.project
    expect(after.bones!.arm.rotation).toBeCloseTo(90, 9)
    expectPoint(boneOrigin(after, 'hand'), boneOrigin(before, 'hand'))
    expect(after.nodes).toBe(before.nodes)
    moveBonePivot(editor, 'arm', { x: 90, y: 100 }, { carry: false })
    expectPoint(boneOrigin(editor.document.project, 'arm'), { x: 90, y: 100 })
    expectPoint(boneOrigin(editor.document.project, 'hand'), boneOrigin(before, 'hand'))
    editor.document.undo()
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('moving a part in Design mode moves it as shown, whatever its bone is keyed to', () => {
    const project = makeProject({
      bones: [bone('arm', null, 100, 100, 0, 50)],
      nodes: [rect('sleeve', { x: 100, y: 90 }, 'arm')],
      tracks: [boneTrack('arm', 'scaleX', [[0, 2]]), boneTrack('arm', 'rotation', [[0, 90]])],
    })
    load(project)
    editor.document.execute(SetNodePropsCommand(['sleeve'], forAll({ transform: { x: 110 } })))
    expect(editor.document.project.nodes.sleeve!.transform).toMatchObject({ x: 110, y: 90 })
  })

  it('rotating a bone in Animate mode with auto-key writes a rotation keyframe', () => {
    load(rig(), 'animate')
    const before = editor.document.project
    editor.timeline.setAutoKey(true)
    editor.playback.seek(500)
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 }, { mergeKey: 'drag' })
    const after = editor.document.project
    expect(after.bones).toBe(before.bones)
    const track = after.tracks.find((item) => item.boneId === 'arm')!
    expect(track).toMatchObject({ nodeId: '', boneId: 'arm', property: 'rotation' })
    // auto-key creating the track after 0 keys the start value too
    expect(track.keyframes).toHaveLength(2)
    expect(track.keyframes[0]).toMatchObject({ time: 0, value: 0 })
    expect(track.keyframes[1].time).toBe(500)
    expect(track.keyframes[1].value).toBeCloseTo(90, 9)
    // The canvas shows the part carried by the keyed pose.
    expectPoint(
      nodePoint(editor.displayProject, 'upper'),
      rotateAbout(nodePoint(before, 'upper'), { x: 100, y: 100 }, 90),
    )
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('with auto-key off a bone edit in Animate mode is a preview the next seek discards', () => {
    load(rig(), 'animate')
    editor.timeline.setAutoKey(false)
    const before = editor.document.project
    editor.playback.seek(250)
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 })
    expect(editor.document.project).toBe(before)
    expect(editor.document.canUndo()).toBe(false)
    expect(editor.displayedPose.arm.rotation).toBeCloseTo(90, 9)
    expectPoint(editor.displayedBones.find((item) => item.id === 'hand')!.origin, {
      x: 100,
      y: 150,
    })
    expect(editor.displayProject.nodes.upper.transform).not.toEqual(before.nodes.upper.transform)
    editor.playback.seek(300)
    editor.playback.seek(250)
    expect(editor.displayedPose.arm.rotation).toBe(0)
    expect(editor.displayProject).toBe(before)
  })

  it("typing a previewed bone's old value again shows the old pose", () => {
    load(rig(), 'animate')
    editor.timeline.setAutoKey(false)
    editor.playback.seek(250)
    editBone(editor, 'arm', { rotation: 40 })
    expect(editor.displayedPose.arm.rotation).toBe(40)
    editBone(editor, 'arm', { rotation: 0 })
    expect(editor.displayedPose.arm.rotation).toBe(0)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('a preview an edit ended stays away after its undo, and one taken back is not keyed', () => {
    load(rig(), 'animate')
    editor.timeline.setAutoKey(false)
    const before = editor.document.project
    editor.playback.seek(250)
    editBone(editor, 'arm', { rotation: 40 })
    editor.document.execute(SetNodePropsCommand(['upper'], forAll({ opacity: 0.5 })))
    editor.document.undo()
    expect(editor.document.project).toBe(before)
    expect(editor.displayedPose.arm.rotation).toBe(0)

    const { y } = editor.displayedPose.arm
    editBone(editor, 'arm', { y: y + 40 })
    editBone(editor, 'arm', { y })
    editor.timeline.setAutoKey(true)
    editBone(editor, 'arm', { x: 77, y })
    const keyed = editor.document.project.tracks.filter((track) => track.boneId === 'arm')
    expect(keyed.map((track) => track.property)).toEqual(['x'])
  })

  it('detaching or deleting with a pose previewed (auto-key off) keeps the part where it is shown (review 2026-12-04)', () => {
    for (const act of [
      () => setNodesBone(editor, ['upper'], null),
      () => deleteBone(editor, 'arm'),
    ]) {
      load(rig(), 'animate')
      editor.timeline.setAutoKey(false)
      editor.playback.seek(250)
      rotateBoneToward(editor, 'arm', { x: 100, y: 200 })
      const shown = (point: Vec2) => nodePoint(editor.displayProject, 'upper', point)
      const before = [corner, { x: 40, y: 20 }].map(shown)
      act()
      expect(editor.document.project.nodes.upper.boneId).toBeUndefined()
      ;[corner, { x: 40, y: 20 }].forEach((point, index) =>
        expectPoint(shown(point), before[index]!),
      )
    }
  })

  it('detaching a part inside an attached group, a pose previewed, keeps it where it shows after the edit (review 2026-12-05)', () => {
    // the edit ends the preview: the group goes back to the keyed pose, the part stays put
    load(
      makeProject({
        bones: [bone('arm', null, 100, 100, 0, 50)],
        nodes: [group('box', ['upper'], {}, 'arm'), rect('upper', { x: 100, y: 90 }, 'arm')],
        rootIds: ['box'],
      }),
      'animate',
    )
    editor.timeline.setAutoKey(false)
    editor.playback.seek(250)
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 })
    expect(editor.posePatch).toBeDefined()
    const shown = (point: Vec2) => nodePoint(editor.displayProject, 'upper', point)
    const points = [corner, { x: 40, y: 20 }]
    const before = points.map(shown)
    setNodesBone(editor, ['upper'], null)
    expect(editor.document.project.nodes.upper.boneId).toBeUndefined()
    points.forEach((point, index) => expectPoint(shown(point), before[index]!))
  })

  it('a bone pose previewed with auto-key off shows a toast once', () => {
    load(rig(), 'animate')
    let toasts = vi.spyOn(editor, 'showToasts')
    expect(editor.timeline.autoKey).toBe(true)
    editor.playback.seek(250)
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 })
    expect(toasts).not.toHaveBeenCalled()

    load(rig(), 'animate')
    toasts = vi.spyOn(editor, 'showToasts')
    editor.timeline.setAutoKey(false)
    editor.playback.seek(250)
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 })
    editor.playback.seek(300)
    rotateBoneToward(editor, 'arm', { x: 100, y: 0 })
    expect(toasts.mock.calls).toMatchObject([[[{ key: 'bones.poseNotSaved' }], 'info']])

    // switched on and off again, the next preview tells once more
    editor.timeline.setAutoKey(true)
    editor.timeline.setAutoKey(false)
    editor.playback.seek(350)
    rotateBoneToward(editor, 'arm', { x: 100, y: 200 })
    expect(toasts).toHaveBeenCalledTimes(2)
  })

  it('an existing bone track is keyed even with auto-key off, as for shapes', () => {
    load(rig({ tracks: [boneTrack('arm', 'x', [[0, 100]])] }), 'animate')
    editor.timeline.setAutoKey(false)
    editor.playback.seek(400)
    editBone(editor, 'arm', { x: 120, rotation: 10 })
    const track = editor.document.project.tracks.find((item) => item.property === 'x')!
    expect(track.keyframes.map((key) => [key.time, key.value])).toEqual([
      [0, 100],
      [400, 120],
    ])
    expect(editor.document.project.tracks.some((item) => item.property === 'rotation')).toBe(false)
    expect(editor.displayedPose.arm).toMatchObject({ x: 120, rotation: 10 })
  })

  it('deleting a bone reparents its children, detaches its parts and removes its tracks and IK', () => {
    const project = makeProject({
      bones: [
        bone('arm', null, 100, 100, 30, 50),
        bone('hand', 'arm', 50, 0, 0, 20),
        bone('target', null, 200, 100),
      ],
      nodes: [rect('upper', { x: 100, y: 90 }, 'arm'), rect('palm', { x: 150, y: 95 }, 'hand')],
      tracks: [
        boneTrack('arm', 'rotation', [
          [0, 30],
          [1000, 60],
        ]),
        boneTrack('hand', 'x', [
          [0, 50],
          [1000, 60],
        ]),
      ],
      ik: [{ id: 'ik', name: 'ik', boneIds: ['hand'], targetId: 'target', bend: 1 }],
    })
    load(project)
    editor.selection.selectBone('arm')
    const handWorld = boneOrigin(project, 'hand')
    deleteBone(editor, 'arm')
    const after = editor.document.project
    expect(after.bones!.arm).toBeUndefined()
    expect(after.bones!.hand.parentId).toBeNull()
    expectPoint(boneOrigin(after, 'hand'), handWorld)
    expect(after.nodes.upper.boneId).toBeUndefined()
    expect(after.nodes.upper.transform).toEqual(project.nodes.upper.transform)
    expect(after.nodes.palm.boneId).toBe('hand')
    expect(after.tracks.some((track) => track.boneId === 'arm')).toBe(false)
    expect(after.ik).toEqual([
      { id: 'ik', name: 'ik', boneIds: ['hand'], targetId: 'target', bend: 1 },
    ])
    // The hand's position track moves with its setup place.
    const shift = after.bones!.hand.x - 50
    expect(after.tracks[0].keyframes.map((key) => key.value)).toEqual([50 + shift, 60 + shift])
    expect(editor.selection.selectedBoneId).toBeNull()

    deleteBone(editor, 'target')
    expect(editor.document.project.ik).toEqual([])
    editor.document.undo()
    editor.document.undo()
    expect(editor.document.project).toBe(project)
  })

  it('reparenting a bone keeps its world place and refuses its own descendant', () => {
    const project = editor.document.project
    editor.document.execute(ReparentBoneCommand('arm', 'hand'))
    expect(editor.document.project).toBe(project)
    expect(editor.document.canUndo()).toBe(false)

    editor.document.execute(SetBoneSetupCommand('arm', { rotation: 40 }, { carry: true }))
    const turned = editor.document.project
    editor.document.execute(ReparentBoneCommand('hand', null))
    const after = editor.document.project
    expect(after.bones!.hand.parentId).toBeNull()
    expectPoint(boneOrigin(after, 'hand'), boneOrigin(turned, 'hand'))
    expect(after.bones!.hand.rotation).toBeCloseTo(40, 9)
    editor.document.undo()
    expect(editor.document.project).toBe(turned)
  })

  it('carrying parts shifts their position tracks by the same change', () => {
    load(
      rig({
        tracks: [
          {
            id: 'upper-x',
            nodeId: 'upper',
            property: 'x',
            keyframes: [
              { id: 'k0', time: 0, value: 100, easing: { kind: 'linear' } },
              { id: 'k1', time: 1000, value: 130, easing: { kind: 'linear' } },
            ],
          },
        ],
      }),
    )
    editor.document.execute(MoveBoneCommand('arm', { x: 110, y: 100 }, { carry: true }))
    const after = editor.document.project
    expect(after.nodes.upper.transform.x).toBeCloseTo(110, 9)
    expect(after.tracks[0].keyframes.map((key) => key.value)).toEqual([110, 140])
  })

  it('undoes and redoes every bone command', () => {
    const commands: Array<[string, () => Command]> = [
      [
        'add',
        () =>
          AddBoneCommand({
            id: 'new',
            name: 'New',
            parentId: 'hand',
            from: { x: 170, y: 100 },
            to: { x: 190, y: 100 },
          }),
      ],
      ['rename', () => RenameBoneCommand('arm', 'Upper arm')],
      ['remove', () => RemoveBoneCommand('hand')],
      ['reparent', () => ReparentBoneCommand('hand', null)],
      ['setup carry', () => SetBoneSetupCommand('arm', { rotation: 15 }, { carry: true })],
      ['setup alone', () => SetBoneSetupCommand('arm', { rotation: 15 }, { carry: false })],
      ['move', () => MoveBoneCommand('hand', { x: 160, y: 110 }, { carry: true })],
      ['attach', () => AttachNodesCommand(['palm'], 'arm')],
      ['detach', () => DetachNodesCommand(['upper'])],
      ['add IK', () => AddIkCommand({ boneId: 'hand' })],
    ]
    for (const [name, make] of commands) {
      load(rig())
      const before = editor.document.project
      editor.document.execute(make())
      const after = editor.document.project
      expect(after, name).not.toBe(before)
      editor.document.undo()
      expect(editor.document.project, name).toBe(before)
      editor.document.redo()
      expect(editor.document.project, name).toBe(after)
    }

    load(rig())
    const ik = addIkToBone(editor, 'hand')!
    expect(editor.document.project.bones![ik.targetId]).toMatchObject({
      name: 'hand target',
      length: 0,
    })
    for (const make of [() => FlipIkBendCommand(ik.ikId), () => RemoveIkCommand(ik.ikId)]) {
      const before = editor.document.project
      editor.document.execute(make())
      const after = editor.document.project
      expect(after).not.toBe(before)
      editor.document.undo()
      expect(editor.document.project).toBe(before)
      editor.document.redo()
      expect(editor.document.project).toBe(after)
    }
    expect(editor.document.project.ik).toEqual([])
    expect(editor.document.project.bones![ik.targetId]).toBeDefined()
  })

  it('makes a root bone, a child at the selected tip and a zero-length bone', () => {
    load(makeProject({ bones: [] }))
    const root = addBoneByDrag(editor, { x: 10, y: 10 }, { x: 60, y: 10 })
    expect(editor.selection.selectedBoneId).toBe(root)
    const child = addBoneByDrag(editor, { x: 63, y: 12 }, { x: 60, y: 50 })
    const project = editor.document.project
    expect(project.bones![child].parentId).toBe(root)
    expectPoint(boneOrigin(project, child), { x: 60, y: 10 })
    const pivot = addBoneByDrag(editor, { x: 200, y: 200 }, { x: 200, y: 200 })
    expect(editor.document.project.bones![pivot].length).toBe(0)
  })

  it('dragging a bone inside an IK chain keys the target, and the tip follows the pointer', () => {
    load(rig(), 'animate')
    const ik = addIkToBone(editor, 'hand')!
    editor.timeline.setAutoKey(true)
    editor.playback.seek(500)
    rotateBoneToward(editor, 'hand', { x: 140, y: 140 })
    const tracks = editor.document.project.tracks.filter((track) => track.boneId === ik.targetId)
    expect(tracks.map((track) => track.property).sort()).toEqual(['x', 'y'])
    const hand = editor.displayedBones.find((item) => item.id === 'hand')!
    expectPoint(hand.tip, { x: 140, y: 140 }, 6)
    expect(hand.inIk).toBe(true)
    expect(editor.displayedBones.find((item) => item.id === ik.targetId)!.ikTarget).toBe(true)
  })

  it('takes the bone matrix out of a transform edit of an attached part', () => {
    load(rig({ tracks: [boneTrack('arm', 'rotation', [[0, 90]])] }), 'animate')
    const shown = editor.displayProject.nodes.upper.transform
    const startPoint = nodePoint(editor.displayProject, 'upper')
    editor.document.execute(
      SetNodePropsCommand(['upper'], forAll({ transform: { x: shown.x + 10 } })),
    )
    expectPoint(nodePoint(editor.displayProject, 'upper'), {
      x: startPoint.x + 10,
      y: startPoint.y,
    })
    expect(editor.document.project.nodes.upper.transform.rotation).toBeCloseTo(0, 9)
  })
})

describe('the displayed pose', () => {
  it('Design mode shows the setup pose and Animate mode the pose at the playhead', () => {
    // arm points at the target by one-bone IK; the hand and the target have keys at 0
    const dot = rect('dot', { x: 10, y: 10 })
    const project = rig({
      bones: [
        bone('arm', null, 100, 100, 0, 50),
        bone('hand', 'arm', 50, 0, 0, 20),
        bone('target', null, 100, 200),
      ],
      nodes: [
        rect('upper', { x: 100, y: 90 }, 'arm'),
        rect('palm', { x: 150, y: 95 }, 'hand'),
        dot,
      ],
      ik: [{ id: 'ik', name: 'ik', boneIds: ['arm'], targetId: 'target', bend: 1 }],
      tracks: [
        boneTrack('hand', 'rotation', [[0, 90]]),
        boneTrack('target', 'x', [[0, 200]]),
        {
          id: 'dot-opacity',
          nodeId: 'dot',
          property: 'opacity',
          keyframes: [{ id: 'k', time: 0, value: 0.5, easing: { kind: 'linear' } }],
        },
      ],
    })
    load(project, 'design')
    // bone tracks are not sampled; IK is solved from the target's setup place
    expect(editor.displayedPose.target.x).toBe(100)
    expect(editor.displayedPose.hand.rotation).toBe(0)
    expect(editor.displayedPose.arm.rotation).toBeCloseTo(90, 9)
    const shown = (id: BoneId) => editor.displayedBones.find((item) => item.id === id)!
    expectPoint(shown('hand').origin, { x: 100, y: 150 })
    expectPoint(shown('target').origin, { x: 100, y: 200 })
    expectPoint(
      nodePoint(editor.displayProject, 'palm'),
      rotateAbout({ x: 150, y: 95 }, { x: 100, y: 100 }, 90),
    )
    // shape tracks are sampled as before
    expect(editor.displayProject.nodes.dot.opacity).toBe(0.5)

    enterMode(editor, 'animate')
    expect(editor.displayedPose.target.x).toBe(200)
    expect(editor.displayedPose.hand.rotation).toBe(90)
    expect(editor.displayedPose.arm.rotation).toBeCloseTo(45, 9)
    expectPoint(shown('target').origin, { x: 200, y: 200 })
    expect(editor.displayProject.nodes.dot.opacity).toBe(0.5)

    // a Design-mode edit of a keyed bone is what the canvas shows
    enterMode(editor, 'design')
    editBone(editor, 'hand', { rotation: 30 })
    expect(editor.displayedPose.hand.rotation).toBe(30)
  })
})

describe('bone selection', () => {
  beforeEach(() => load(rig()))

  it('is one bone, exclusive with the layer selection', () => {
    editor.selection.select(['upper'])
    editor.selection.selectBone('arm')
    expect(editor.selection.selectedIds).toEqual([])
    expect(editor.selectedBone?.id).toBe('arm')
    editor.selection.select(['palm'])
    expect(editor.selection.selectedBoneId).toBeNull()
    expect(editor.selectedBone).toBeNull()
    editor.selection.selectBone('hand')
    editor.selection.clear()
    expect(editor.selection.selectedBoneId).toBeNull()
  })

  it('lists the displayed bones in artboard space', () => {
    expect(editor.displayedBones.map((item) => item.id)).toEqual(['arm', 'hand'])
    const [arm, hand] = editor.displayedBones
    expectPoint(arm.origin, { x: 100, y: 100 })
    expectPoint(arm.tip, { x: 150, y: 100 })
    expectPoint(hand.tip, { x: 170, y: 100 })
    expect(arm.ikTarget || arm.inIk).toBe(false)
  })
})

describe('bones and layers', () => {
  beforeEach(() => load(rig()))

  it('copying drops boneId; deleting a part leaves the bone; the dropdown attaches and detaches', () => {
    editor.selection.select(['upper'])
    copySelection(editor)
    expect(editor.document.project.nodes.upper.boneId).toBe('arm')
    pasteClipboard(editor)
    const [copy] = editor.selection.selectedIds
    expect(editor.document.project.nodes[copy!]!.boneId).toBeUndefined()

    editor.document.execute(RemoveNodesCommand(['upper']))
    expect(editor.document.project.bones!.arm).toBeDefined()

    setNodesBone(editor, ['palm'], 'arm')
    expect(editor.document.project.nodes.palm.boneId).toBe('arm')
    setNodesBone(editor, ['palm'], null)
    expect(editor.document.project.nodes.palm.boneId).toBeUndefined()
  })
})

describe('bone tracks in the timeline commands', () => {
  beforeEach(() => load(rig(), 'animate'))

  it('adds, moves, eases, deletes and pastes keys of a bone track', () => {
    const start = editor.document.project
    editor.document.execute(SetKeyframeCommand({ boneId: 'arm' }, 'rotation', 0, 0))
    editor.document.execute(SetKeyframeCommand({ boneId: 'arm' }, 'rotation', 500, 45))
    let track = editor.document.project.tracks[0]
    expect(track).toMatchObject({ nodeId: '', boneId: 'arm', property: 'rotation' })
    expect(track.keyframes.map((key) => key.value)).toEqual([0, 45])

    const [first, second] = track.keyframes
    editor.document.execute(MoveKeyframesCommand([second.id], 250))
    editor.document.execute(SetKeyframeEasingCommand([first.id], { kind: 'hold' }))
    track = editor.document.project.tracks[0]
    expect(track.keyframes.map((key) => key.time)).toEqual([0, 750])
    expect(track.keyframes[0].easing).toEqual({ kind: 'hold' })

    const paste = PasteKeyframesCommand(
      [
        {
          nodeId: '',
          boneId: 'hand',
          property: 'x',
          time: 0,
          value: 55,
          easing: { kind: 'linear' },
        },
      ],
      100,
    )
    editor.document.execute(paste)
    expect(editor.document.project.tracks[1]).toMatchObject({
      nodeId: '',
      boneId: 'hand',
      property: 'x',
    })
    expect(editor.displayedPose.hand.x).toBe(55)

    editor.document.execute(RemoveKeyframesCommand([first.id, second.id]))
    expect(editor.document.project.tracks.some((item) => item.boneId === 'arm')).toBe(false)
    for (let step = 0; step < 6; step += 1) editor.document.undo()
    expect(editor.document.project).toBe(start)
  })
})
