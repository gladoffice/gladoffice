// SPDX-License-Identifier: Apache-2.0
// Properties of a bone, and the Bone dropdown of parts (docs/spec/svg-bones.md, Editing).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import { bone, boneTrack, makeProject, rect } from '../../bones/testing'
import { loadLazyParts } from '../../lazy-parts'
import type { Project } from '../../model/types'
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

describe('the Bone dropdown of parts', () => {
  it('lists None and every bone indented, attaches, detaches and shows a mixed state', () => {
    const { editor, view } = setup(rig())
    editor.selection.select(['sleeve'])
    flushSync()
    const select = view.getByRole('combobox', { name: 'Bone' }) as HTMLSelectElement
    expect(select.value).toBe('arm')
    expect([...select.options].map((option) => option.textContent)).toEqual([
      'None',
      'arm',
      '   hand',
    ])
    editor.selection.select(['sleeve', 'glove'])
    flushSync()
    expect(select.selectedOptions[0].textContent).toBe('Mixed')
    select.value = 'hand'
    fireEvent.change(select)
    flushSync()
    const nodes = editor.document.project.nodes
    expect([nodes.sleeve.boneId, nodes.glove.boneId]).toEqual(['hand', 'hand'])
    select.value = ''
    fireEvent.change(select)
    flushSync()
    expect(editor.document.project.nodes.sleeve.boneId).toBeUndefined()
  })

  it('is absent while the document has no bones', () => {
    const { editor, view } = setup(makeProject({ bones: [], nodes: [rect('box', {})] }))
    editor.selection.select(['box'])
    flushSync()
    expect(view.queryByRole('combobox', { name: 'Bone' })).toBeNull()
  })
})
