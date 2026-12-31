// SPDX-License-Identifier: Apache-2.0
// The Bone tool and posing on the canvas, through the pointer (docs/spec/svg-bones.md, Editing).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { boneWorldMatrices, setupPose } from '../../bones/pose'
import { bone, expectPoint, makeProject, rect } from '../../bones/testing'
import { loadLazyParts } from '../../lazy-parts'
import type { Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import CanvasStage from './CanvasStage.svelte'

beforeAll(() => loadLazyParts())

// The artboard is 800 × 600 and drawn at 800 × 600 client pixels from the page's corner,
// so a client point is the same artboard point.
beforeEach(() => {
  vi.spyOn(SVGSVGElement.prototype, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    left: 0,
    top: 0,
    right: 800,
    bottom: 600,
    width: 800,
    height: 600,
    toJSON: () => ({}),
  })
  for (const name of ['setPointerCapture', 'releasePointerCapture'] as const)
    Object.defineProperty(Element.prototype, name, { configurable: true, value: () => undefined })
  Object.defineProperty(Element.prototype, 'hasPointerCapture', {
    configurable: true,
    value: () => false,
  })
})

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
})

function setup(project: Project, mode: 'design' | 'animate' = 'design') {
  const editor = new Editor()
  editor.document.replaceProject(project, true)
  enterMode(editor, mode)
  const view = render(CanvasStage, { context: editorContext(editor) })
  const viewport = view.container.querySelector<HTMLElement>('.canvas-viewport')!
  return { editor, view, viewport }
}

type Point = [number, number]

/** Presses on `target`, moves through `path` and releases, as one pointer. */
function drag(
  viewport: HTMLElement,
  target: Element,
  from: Point,
  path: Point[],
  modifiers: { altKey?: boolean; shiftKey?: boolean } = {},
) {
  const init = (point: Point) => ({
    pointerId: 1,
    button: 0,
    clientX: point[0],
    clientY: point[1],
    ...modifiers,
  })
  fireEvent.pointerDown(target, init(from))
  for (const point of path) fireEvent.pointerMove(viewport, init(point))
  fireEvent.pointerUp(viewport, init(path.at(-1) ?? from))
  flushSync()
}

function part(viewport: HTMLElement, id: string, name: 'body' | 'tip' | 'joint'): Element {
  const element = viewport.querySelector(`[data-bone-id="${id}"][data-bone-part="${name}"]`)
  if (!element) throw new Error(`no ${name} for bone ${id}`)
  return element
}

/** An arm along x from (100, 100), 100 long, a hand at its tip and a part on the arm. */
function arm(): Project {
  return makeProject({
    bones: [bone('arm', null, 100, 100, 0, 100), bone('hand', 'arm', 100, 0, 0, 50)],
    nodes: [rect('sleeve', { x: 120, y: 90 }, 'arm')],
  })
}

function world(project: Project, id: string) {
  const matrix = boneWorldMatrices(project, setupPose(project)).get(id)!
  return { x: matrix.e, y: matrix.f }
}

describe('bones on the canvas', () => {
  it('the bone tool makes a root bone, a child at the tip and a zero-length bone', () => {
    const { editor, viewport } = setup(makeProject({ bones: [] }))
    editor.tool.setTool('bone')
    flushSync()
    const artboard = viewport.querySelector('.artboard-background')!
    drag(
      viewport,
      artboard,
      [100, 100],
      [
        [150, 100],
        [200, 100],
      ],
    )
    const project1 = editor.document.project
    const [root] = Object.keys(project1.bones!)
    expect(project1.bones![root]).toMatchObject({ parentId: null, x: 100, y: 100, length: 100 })
    expect(editor.selection.selectedBoneId).toBe(root)

    // a drag starting 5 px from the selected tip starts exactly at it
    drag(
      viewport,
      artboard,
      [204, 103],
      [
        [204, 150],
        [200, 200],
      ],
    )
    const project2 = editor.document.project
    const child = Object.keys(project2.bones!).find((id) => id !== root)!
    expect(project2.bones![child].parentId).toBe(root)
    expectPoint(world(project2, child), { x: 200, y: 100 })
    expect(project2.bones![child].length).toBeCloseTo(100)

    // a click without a drag
    drag(viewport, artboard, [400, 400], [])
    const pivot = Object.keys(editor.document.project.bones!).find(
      (id) => id !== root && id !== child,
    )!
    expect(editor.document.project.bones![pivot].length).toBe(0)
    expectPoint(world(editor.document.project, pivot), { x: 400, y: 400 })
    // the overlay draws all three, the tool stays until Escape
    expect(viewport.querySelectorAll('.bone-overlay [data-bone-part="joint"]')).toHaveLength(3)
    expect(editor.tool.active).toBe('bone')
  })

  it('a zero-length bone shows as a cross at once', () => {
    const { editor, viewport } = setup(makeProject({ bones: [] }))
    editor.tool.setTool('bone')
    flushSync()
    drag(viewport, viewport.querySelector('.artboard-background')!, [300, 200], [])
    const [id] = Object.keys(editor.document.project.bones!)
    const joint = part(viewport, id, 'joint')
    expect(joint.querySelector('path.bone-pivot-cross')?.getAttribute('d')).toMatch(/^M\S+ 200H/)
  })

  it("a bone's tip wins over the selection handles while bones show", () => {
    // the sleeve's right edge handles lie on the arm's tip at (200, 100)
    const project = makeProject({
      bones: [bone('arm', null, 100, 100, 0, 100)],
      nodes: [rect('sleeve', { x: 160, y: 90 }, 'arm')],
    })
    const { editor, viewport } = setup(project)
    editor.selection.select(['sleeve'])
    flushSync()
    const handles = viewport.querySelector('.selection-overlay')!
    const bones = viewport.querySelector('.bone-overlay')!
    // later in the document is painted above and hit first
    expect(handles.compareDocumentPosition(bones) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    drag(viewport, part(viewport, 'arm', 'tip'), [200, 100], [[100, 200]])
    const after = editor.document.project
    expect(after.bones!.arm.rotation).toBeCloseTo(90)
    expect(after.nodes.sleeve.transform.scaleX).toBe(1)
    expect(after.nodes.sleeve.transform.scaleY).toBe(1)
  })

  it('selecting a bone outlines its attached parts', () => {
    const { editor, viewport } = setup(arm())
    expect(viewport.querySelector('.bone-part-highlight')).toBeNull()
    editor.selection.selectBone('arm')
    flushSync()
    const boxes = viewport.querySelectorAll('.bone-overlay .bone-part-highlight')
    expect(boxes).toHaveLength(1)
    expect(boxes[0].getAttribute('data-part-id')).toBe('sleeve')
    expect(Number(boxes[0].getAttribute('width'))).toBeCloseTo(40)
    editor.selection.selectBone('hand')
    flushSync()
    expect(viewport.querySelector('.bone-part-highlight')).toBeNull()
  })

  it('rotating a bone in Design mode carries its parts and children in one undo step', () => {
    const { editor, viewport } = setup(arm())
    const before = editor.document.project
    drag(
      viewport,
      part(viewport, 'arm', 'body'),
      [150, 100],
      [
        [150, 120],
        [130, 150],
        [100, 200],
      ],
    )
    const after = editor.document.project
    expect(editor.selection.selectedBoneId).toBe('arm')
    expect(after.bones!.arm.rotation).toBeCloseTo(90)
    // the child keeps its local values and so turns with the arm
    expect(after.bones!.hand).toEqual(before.bones!.hand)
    expectPoint(world(after, 'hand'), { x: 100, y: 200 })
    expect(after.nodes.sleeve.transform.rotation).toBeCloseTo(90)
    editor.document.undo()
    expect(editor.document.project).toBe(before)
  })

  it('Alt-dragging a bone in Design mode leaves parts and children in place', () => {
    const { editor, viewport } = setup(arm())
    const before = editor.document.project
    drag(
      viewport,
      part(viewport, 'arm', 'tip'),
      [200, 100],
      [
        [150, 150],
        [100, 200],
      ],
      {
        altKey: true,
      },
    )
    const after = editor.document.project
    expect(after.bones!.arm.rotation).toBeCloseTo(90)
    expect(after.nodes.sleeve).toEqual(before.nodes.sleeve)
    expectPoint(world(after, 'hand'), world(before, 'hand'))
  })

  it('rotating a bone in Animate mode with auto-key writes a rotation keyframe', () => {
    const { editor, viewport } = setup(arm(), 'animate')
    editor.timeline.setAutoKey(true)
    editor.playback.seek(500)
    flushSync()
    drag(
      viewport,
      part(viewport, 'arm', 'body'),
      [150, 100],
      [
        [130, 150],
        [100, 200],
      ],
    )
    const project = editor.document.project
    expect(project.bones!.arm.rotation).toBe(0)
    const tracks = project.tracks.filter((track) => track.boneId === 'arm')
    expect(tracks.map((track) => track.property)).toEqual(['rotation'])
    // the track starts with the setup rotation at 0
    expect(tracks[0].keyframes).toHaveLength(2)
    expect(tracks[0].keyframes[0]).toMatchObject({ time: 0, value: 0 })
    expect(tracks[0].keyframes[1].time).toBe(500)
    expect(tracks[0].keyframes[1].value as number).toBeCloseTo(90)
    // one drag, one undo step
    editor.document.undo()
    expect(editor.document.project.tracks).toEqual([])
  })

  it('dragging a joint moves the bone, Shift snaps a rotation to 15°', () => {
    const { editor, viewport } = setup(arm())
    drag(
      viewport,
      part(viewport, 'arm', 'joint'),
      [100, 100],
      [
        [110, 130],
        [120, 140],
      ],
    )
    expect(editor.document.project.bones!.arm).toMatchObject({ x: 120, y: 140 })
    drag(viewport, part(viewport, 'arm', 'body'), [170, 140], [[200, 190]], { shiftKey: true })
    expect(editor.document.project.bones!.arm.rotation).toBe(30)
  })

  it('clicking empty canvas clears the bone selection', () => {
    const { editor, viewport } = setup(arm())
    editor.selection.selectBone('arm')
    flushSync()
    drag(viewport, viewport.querySelector('.artboard-background')!, [600, 500], [])
    expect(editor.selection.selectedBoneId).toBeNull()
  })

  it('draws the selected bone and its IK target in the accent, and hides with Show bones', () => {
    const project = {
      ...arm(),
      bones: { ...arm().bones!, goal: bone('goal', null, 250, 150) },
      boneOrder: ['arm', 'hand', 'goal'],
      ik: [{ id: 'ik', name: 'hand IK', boneIds: ['arm', 'hand'], targetId: 'goal', bend: 1 }],
    } satisfies Project
    const { editor, viewport } = setup(project)
    editor.selection.selectBone('hand')
    flushSync()
    const selected = [...viewport.querySelectorAll('.bone.is-selected')].map((element) =>
      element.getAttribute('data-bone'),
    )
    expect(selected.sort()).toEqual(['goal', 'hand'])
    expect(viewport.querySelector('[data-bone-id="goal"]')!.classList).toContain('bone-target')
    // the overlay is outside the artwork group
    expect(viewport.querySelector('[clip-path] .bone-overlay')).toBeNull()
    editor.view.setShowBones(false)
    flushSync()
    expect(viewport.querySelector('.bone-overlay')).toBeNull()
  })
})
