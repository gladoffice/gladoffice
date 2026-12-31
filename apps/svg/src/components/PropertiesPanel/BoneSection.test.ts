// SPDX-License-Identifier: Apache-2.0
// Properties of a bone, and the Bone dropdown of parts (docs/spec/svg-bones.md, Editing).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { bone, boneTrack, makeProject, rect } from '../../bones/testing'
import { loadLazyParts } from '../../lazy-parts'
import { optionLabels, pickOption } from './select-testing'
import { createPath } from '../../model/factories'
import type { PathNode, Project } from '../../model/types'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import PropertiesPanel from './PropertiesPanel.svelte'

// the bone's section loads on first use (lazy-parts.ts): here at once
beforeAll(loadLazyParts)
afterEach(() => document.body.replaceChildren())

function rig(tracks: Project['tracks'] = []): Project {
  return makeProject({
    bones: [bone('arm', null, 100, 100, 0, 80), bone('hand', 'arm', 80, 0, 10, 40)],
    nodes: [rect('sleeve', { x: 100, y: 90 }, 'arm'), rect('glove', { x: 180, y: 90 })],
    tracks,
  })
}

function setup(project: Project, mode: 'design' | 'animate' = 'design') {
  const editor = new Editor()
  editor.document.replaceProject(project, true)
  enterMode(editor, mode)
  const view = render(PropertiesPanel, { context: editorContext(editor) })
  return { editor, view }
}

function number(view: ReturnType<typeof setup>['view'], name: string): HTMLInputElement {
  return view.getByRole('spinbutton', { name }) as HTMLInputElement
}

describe('bone properties', () => {
  it('typed text is dropped once another bone is selected without leaving the field', () => {
    const { editor, view } = setup(rig())
    editor.selection.selectBone('hand')
    flushSync()
    const length = number(view, 'Length')
    fireEvent.focus(length)
    length.value = '77'
    fireEvent.input(length)
    // only the bone changes: no layer was selected before or after
    editor.selection.selectBone('arm')
    flushSync()
    expect(length.value).toBe('80')
    fireEvent.blur(length)
    flushSync()
    expect(editor.document.project.bones!.hand.length).toBe(40)
    expect(editor.document.project.bones!.arm.length).toBe(80)
  })

  it('shows name, X, Y, rotation and length and edits the setup pose in Design mode', () => {
    const { editor, view } = setup(rig())
    editor.selection.selectBone('hand')
    flushSync()
    expect(view.getByRole('textbox', { name: 'Bone name' })).toHaveProperty('value', 'hand')
    expect(number(view, 'X').value).toBe('80')
    expect(number(view, 'Rotation').value).toBe('10')
    expect(number(view, 'Length').value).toBe('40')
    // no keyframe buttons in Design mode
    expect(view.queryByRole('button', { name: /keyframe/i })).toBeNull()
    const length = number(view, 'Length')
    fireEvent.focus(length)
    length.value = '55'
    fireEvent.input(length)
    // moving to the next field leaves this one, as in a browser, and sends the value
    fireEvent.blur(length)
    flushSync()
    expect(editor.document.project.bones!.hand.length).toBe(55)
    const name = view.getByRole('textbox', { name: 'Bone name' }) as HTMLInputElement
    name.value = 'wrist'
    fireEvent.blur(name)
    flushSync()
    expect(editor.document.project.bones!.hand.name).toBe('wrist')
    // each edit is one undo step, and the fields follow the history
    editor.document.undo()
    flushSync()
    expect(editor.document.project.bones!.hand.name).toBe('hand')
    expect(view.getByRole('textbox', { name: 'Bone name' })).toHaveProperty('value', 'hand')
    editor.document.undo()
    flushSync()
    expect(editor.document.project.bones!.hand.length).toBe(40)
    expect(number(view, 'Length').value).toBe('40')
    editor.document.redo()
    flushSync()
    expect(number(view, 'Length').value).toBe('55')
  })

  it('the bone properties are labelled Rotation and Length', () => {
    const { editor, view } = setup(rig())
    editor.selection.selectBone('hand')
    flushSync()
    const labels = [...view.container.querySelectorAll('.property-field > span:first-child')]
    expect(labels.map((label) => label.textContent)).toEqual(['X', 'Y', 'Rotation', 'Length'])
  })

  it('keys X, Y and rotation with the keyframe buttons in Animate mode', () => {
    const { editor, view } = setup(rig([boneTrack('arm', 'rotation', [[0, 0]])]), 'animate')
    editor.selection.selectBone('arm')
    editor.playback.seek(500)
    flushSync()
    const rotationKey = view.getByRole('button', { name: 'Set Rotation keyframe' })
    expect(rotationKey.getAttribute('aria-pressed')).toBe('false')
    view.getByRole('button', { name: 'Set Position X keyframe' }).click()
    flushSync()
    const track = editor.document.project.tracks.find(
      (item) => item.boneId === 'arm' && item.property === 'x',
    )!
    expect(track.keyframes).toMatchObject([{ time: 500, value: 100 }])
    expect(editor.timeline.expandedBoneIds).toContain('arm')
  })

  it('Scale X stretches a bone in Animate mode only, keyed as its other values', () => {
    const { editor, view } = setup(rig())
    editor.selection.selectBone('arm')
    flushSync()
    expect(view.queryByRole('spinbutton', { name: 'Scale X' })).toBeNull()
    enterMode(editor, 'animate')
    editor.timeline.autoKey = true
    editor.playback.seek(500)
    flushSync()
    const field = number(view, 'Scale X')
    expect(field.value).toBe('1')
    fireEvent.focus(field)
    field.value = '1.5'
    fireEvent.input(field)
    fireEvent.blur(field)
    flushSync()
    const track = editor.document.project.tracks.find((item) => item.boneId === 'arm')!
    expect(track.property).toBe('scaleX')
    expect(track.keyframes).toMatchObject([
      { time: 0, value: 1 },
      { time: 500, value: 1.5 },
    ])
    // the hand hangs from the arm's tip
    expect(editor.displayedBones.find((item) => item.id === 'hand')!.origin.x).toBeCloseTo(220)
    expect(editor.displayedBones.find((item) => item.id === 'arm')!.tip.x).toBeCloseTo(220)
    editor.document.undo()
    expect(editor.document.project.tracks).toEqual([])
  })

  it('adds IK in Design mode, with One bone, and flips the bend', () => {
    const { editor, view } = setup(rig())
    editor.selection.selectBone('hand')
    flushSync()
    view.getByRole('button', { name: 'Add IK' }).click()
    flushSync()
    const [constraint] = editor.document.project.ik!
    expect(constraint).toMatchObject({ name: 'hand IK', boneIds: ['arm', 'hand'] })
    const target = editor.document.project.bones![constraint.targetId]
    expect(target).toMatchObject({ name: 'hand target', length: 0, parentId: null })
    view.getByRole('button', { name: 'Flip bend' }).click()
    flushSync()
    expect(editor.document.project.ik![0].bend).toBe(-constraint.bend)
    expect(view.queryByRole('button', { name: 'Add IK' })).toBeNull()

    editor.document.undo()
    editor.document.undo()
    flushSync()
    view.getByRole('checkbox', { name: 'One bone' }).click()
    view.getByRole('button', { name: 'Add IK' }).click()
    flushSync()
    expect(editor.document.project.ik![0].boneIds).toEqual(['hand'])
  })

  it('offers Add IK in Design mode only', () => {
    const { editor, view } = setup(rig(), 'animate')
    editor.selection.selectBone('hand')
    flushSync()
    expect(view.getByRole('button', { name: 'Add IK' })).toHaveProperty('disabled', true)
  })

  it('the IK controls explain themselves in tooltips', () => {
    const { editor, view } = setup(rig())
    editor.selection.selectBone('hand')
    flushSync()
    const ik = 'IK: drag the hand and the arm follows'
    expect(view.getByRole('heading', { name: 'IK' }).getAttribute('title')).toBe(ik)
    expect(view.getByRole('button', { name: 'Add IK' }).getAttribute('title')).toBe(ik)
    const oneBone = view.getByRole('checkbox', { name: 'One bone' }).closest('label')!
    expect(oneBone.getAttribute('title')).toMatch(/^One bone: /)
    view.getByRole('button', { name: 'Add IK' }).click()
    flushSync()
    expect(view.getByRole('button', { name: 'Flip bend' }).getAttribute('title')).toMatch(
      /^Flip bend: /,
    )
  })
})

describe('IK mix and softness', () => {
  function withIk(mix?: number): Project {
    const project = rig([
      boneTrack('arm', 'rotation', [
        [0, 0],
        [1000, 40],
      ]),
    ])
    return {
      ...project,
      bones: { ...project.bones, target: bone('target', null, 200, 100) },
      boneOrder: [...project.boneOrder!, 'target'],
      ik: [
        {
          id: 'ik',
          name: 'hand IK',
          boneIds: ['arm', 'hand'],
          targetId: 'target',
          bend: 1,
          ...(mix === undefined ? {} : { mix }),
        },
      ],
    }
  }
  const type = (field: HTMLInputElement, values: string[]) => {
    fireEvent.focus(field)
    for (const value of values) {
      field.value = value
      fireEvent.input(field)
    }
    fireEvent.blur(field)
    flushSync()
  }

  it('the IK section edits Mix and Softness, one undo step per edit', () => {
    const { editor, view } = setup(withIk())
    editor.selection.selectBone('hand')
    flushSync()
    const ik = () => editor.document.project.ik![0]!
    expect(number(view, 'Mix').value).toBe('100')
    expect(number(view, 'Softness').value).toBe('0')
    expect(number(view, 'Mix').closest('.property-field')!.getAttribute('title')).toMatch(
      /^How much the IK pose is used/,
    )
    expect(number(view, 'Softness').closest('.property-field')!.getAttribute('title')).toMatch(
      /eases out/,
    )
    type(number(view, 'Mix'), ['8', '80', '40'])
    expect(ik().mix).toBe(0.4)
    type(number(view, 'Softness'), ['15'])
    expect(ik().softness).toBe(15)
    editor.document.undo()
    flushSync()
    expect(ik().softness).toBeUndefined()
    expect(ik().mix).toBe(0.4)
    editor.document.undo()
    flushSync()
    expect('mix' in ik()).toBe(false)
    expect(number(view, 'Mix').value).toBe('100')
  })

  it('in Animate mode Mix and Flip bend key the constraint at the playhead', () => {
    const { editor, view } = setup(withIk(), 'animate')
    editor.selection.selectBone('hand')
    editor.playback.seek(500)
    flushSync()
    const track = (property: string) =>
      editor.document.project.tracks.find(
        (item) => item.boneId === 'hand' && item.property === property,
      )
    type(number(view, 'Mix'), ['30'])
    // auto-key: the value before the edit at 0, the new one at the playhead
    expect(track('ikMix')!.keyframes.map((key) => [key.time, key.value])).toEqual([
      [0, 1],
      [500, 0.3],
    ])
    expect('mix' in editor.document.project.ik![0]!).toBe(false)
    expect(number(view, 'Mix').value).toBe('30')
    // a mix below 1: the arm's rotation field shows and keys its own (FK) rotation
    editor.selection.selectBone('arm')
    flushSync()
    expect(number(view, 'Rotation').disabled).toBe(false)
    expect(number(view, 'Rotation').value).toBe('20')
    editor.selection.selectBone('hand')
    flushSync()

    view.getByRole('button', { name: 'Flip bend' }).click()
    flushSync()
    expect(track('ikBend')!.keyframes.map((key) => [key.time, key.value])).toEqual([
      [0, 1],
      [500, -1],
    ])
    expect(editor.document.project.ik![0]!.bend).toBe(1)

    // auto-key off and no track: the constraint's own value
    editor.timeline.autoKey = false
    editor.document.undo()
    editor.document.undo()
    flushSync()
    type(number(view, 'Mix'), ['60'])
    expect(track('ikMix')).toBeUndefined()
    expect(editor.document.project.ik![0]!.mix).toBe(0.6)
    // a value out of range is keyed clamped, so the curve keeps its shape (review 2026-12-08)
    editor.timeline.autoKey = true
    type(number(view, 'Mix'), ['200'])
    expect(track('ikMix')!.keyframes.at(-1)!.value).toBe(1)
  })
})

describe('the Bone dropdown of parts', () => {
  it('lists None and every bone indented, attaches, detaches and shows a mixed state', async () => {
    const { editor, view } = setup(rig())
    editor.selection.select(['sleeve'])
    flushSync()
    const select = () => view.getByRole('combobox', { name: 'Bone' }) as HTMLButtonElement
    expect(select().value).toBe('arm')
    expect(await optionLabels(select)).toEqual(['None', 'arm', '   hand'])
    editor.selection.select(['sleeve', 'glove'])
    flushSync()
    expect(select().textContent!.trim()).toBe('Mixed')
    await pickOption(select, 'hand')
    const nodes = editor.document.project.nodes
    expect([nodes.sleeve.boneId, nodes.glove.boneId]).toEqual(['hand', 'hand'])
    await pickOption(select, '')
    expect(editor.document.project.nodes.sleeve.boneId).toBeUndefined()
  })

  it('Bends with adds and takes away further bones of a path, in Design mode', async () => {
    const project = rig()
    project.nodes.sleeve = {
      ...createPath({ id: 'sleeve', name: 'sleeve', d: 'M0 0 H100' }),
      boneId: 'arm',
    }
    const { editor, view } = setup(project)
    editor.selection.select(['sleeve'])
    flushSync()
    const select = () => view.getByRole('combobox', { name: 'Bends with' }) as HTMLButtonElement
    const bones = () => (editor.document.project.nodes.sleeve as PathNode).bendBoneIds
    expect(await optionLabels(select)).toEqual(['None', '   hand'])
    await pickOption(select, 'hand')
    expect(bones()).toEqual(['hand'])
    expect(select().textContent!.trim()).toBe('hand')
    expect(await optionLabels(select)).toEqual(['hand', '✓    hand'])
    await pickOption(select, 'hand')
    expect(bones()).toBeUndefined()
    editor.document.undo()
    expect(bones()).toEqual(['hand'])
    enterMode(editor, 'animate')
    flushSync()
    expect(select().disabled).toBe(true)
    // a layer that is no path has none
    editor.selection.select(['glove'])
    flushSync()
    expect(view.queryByRole('combobox', { name: 'Bends with' })).toBeNull()
  })

  it('is absent while the document has no bones', () => {
    const { editor, view } = setup(makeProject({ bones: [], nodes: [rect('box', {})] }))
    editor.selection.select(['box'])
    flushSync()
    expect(view.queryByRole('combobox', { name: 'Bone' })).toBeNull()
  })
})
