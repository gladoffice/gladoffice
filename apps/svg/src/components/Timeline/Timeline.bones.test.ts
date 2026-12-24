// SPDX-License-Identifier: Apache-2.0
// Bone tracks in the timeline (docs/spec/svg-bones.md, Editing: Timeline).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import { bone, boneTrack, makeProject } from '../../bones/testing'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import Timeline from './Timeline.svelte'

afterEach(() => document.body.replaceChildren())

function setup() {
  const editor = new Editor()
  editor.document.replaceProject(
    makeProject({
      bones: [
        bone('thigh', null, 100, 100, 90, 80),
        bone('shin', 'thigh', 80, 0, 0, 80),
        bone('foot', null, 100, 260),
      ],
      tracks: [
        boneTrack('shin', 'rotation', [
          [0, 0],
          [500, 30],
        ]),
        boneTrack('foot', 'x', [
          [0, 100],
          [1000, 160],
        ]),
      ],
      ik: [{ id: 'leg', name: 'shin IK', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
    }),
    true,
  )
  enterMode(editor, 'animate')
  const view = render(Timeline, { context: editorContext(editor) })
  return { editor, view }
}

const labels = (view: ReturnType<typeof setup>['view']) =>
  [...view.container.querySelectorAll('.timeline-row-label')].map((label) =>
    label.textContent?.trim(),
  )

describe('Timeline bone tracks', () => {
  it('lists bones with the bone glyph; selecting a bone reveals its rows', () => {
    const { editor, view } = setup()
    expect(labels(view)).toEqual(['thigh', 'shin', 'foot'])
    expect(view.container.querySelectorAll('.timeline-bone-label .ui-icon-bone')).toHaveLength(3)
    editor.selection.selectBone('foot')
    flushSync()
    expect(labels(view)).toEqual(['thigh', 'shin', 'foot', 'Position X'])
    // a click on a bone row selects that bone
    view.container.querySelectorAll<HTMLElement>('.timeline-row-label')[1].click()
    flushSync()
    expect(editor.selection.selectedBoneId).toBe('shin')
    expect(labels(view)).toEqual(['thigh', 'shin', 'Rotation', 'foot', 'Position X'])
  })

  it('greys the rotation rows of an IK chain with a tooltip', () => {
    const { editor, view } = setup()
    editor.selection.selectBone('shin')
    flushSync()
    const row = view.container.querySelector('.timeline-row.is-ik-driven')!
    expect(row.textContent).toContain('Rotation')
    expect(row.querySelector('.timeline-row-label')!.getAttribute('title')).toContain('IK')
  })

  it('Delete on a keyframe gives the focus to the timeline', () => {
    const { editor, view } = setup()
    editor.selection.selectBone('foot')
    flushSync()
    const [first] = view.getAllByRole('button', { name: /Position X keyframe/ })
    editor.timeline.selectKeyframes([first!.dataset.keyframeId!])
    first!.focus()
    fireEvent.keyDown(first!, { key: 'Delete' })
    flushSync()
    expect(first!.isConnected).toBe(false)
    expect(document.activeElement).toBe(view.container.querySelector('.timeline-dock'))
  })

  it('moves, copies and deletes bone keys like any other', () => {
    const { editor, view } = setup()
    editor.selection.selectBone('foot')
    flushSync()
    const keys = view.getAllByRole('button', { name: /Position X keyframe/ })
    expect(keys).toHaveLength(2)
    editor.timeline.selectKeyframes(['foot-x-1'])
    flushSync()
    const dock = view.container.querySelector<HTMLElement>('.timeline-dock')!
    fireEvent.keyDown(dock, { key: 'c', ctrlKey: true })
    editor.playback.seek(500)
    flushSync()
    fireEvent.keyDown(dock, { key: 'v', ctrlKey: true })
    flushSync()
    const track = editor.document.project.tracks.find((item) => item.boneId === 'foot')!
    expect(track.keyframes.map((key) => key.time)).toEqual([0, 500, 1000])
    expect(track.nodeId).toBe('')
    fireEvent.keyDown(dock, { key: 'Delete' })
    flushSync()
    expect(
      editor.document.project.tracks.find((item) => item.boneId === 'foot')!.keyframes,
    ).toHaveLength(2)
  })
})
