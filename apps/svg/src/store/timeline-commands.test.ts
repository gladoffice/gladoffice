// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import { SetProjectTimingCommand } from './project-commands'
import { bone, makeProject } from '../bones/testing'
import { PasteKeyframesCommand } from './timeline-commands'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

describe('timeline commands', () => {
  beforeEach(() => {
    editor.document.replaceProject(createDefaultProject(), true)
  })

  it('pastes keyframes at the playhead with values and easings intact', () => {
    const project = editor.document.project
    const nodeId = project.rootIds[0]
    const command = PasteKeyframesCommand(
      [
        { nodeId, property: 'x', time: 100, value: 12, easing: { kind: 'hold' } },
        { nodeId, property: 'x', time: 250, value: 42, easing: { kind: 'linear' } },
      ],
      1000,
    )
    editor.document.execute(command)

    expect(editor.document.project.tracks[0].keyframes).toMatchObject([
      { id: command.pastedIds[0], time: 1000, value: 12, easing: { kind: 'hold' } },
      { id: command.pastedIds[1], time: 1150, value: 42, easing: { kind: 'linear' } },
    ])
    editor.document.undo()
    expect(editor.document.project.tracks).toEqual([])
  })

  it('IK keys are pasted only while their constraint is there', () => {
    const rig = makeProject({
      bones: [
        bone('thigh', null, 0, 0, 0, 80),
        bone('shin', 'thigh', 80, 0, 0, 80),
        bone('foot', null, 100, 0),
      ],
      ik: [{ id: 'leg', name: 'Leg', boneIds: ['thigh', 'shin'], targetId: 'foot', bend: 1 }],
    })
    const command = PasteKeyframesCommand(
      (['ikMix', 'ikBend', 'rotation'] as const).map((property) => ({
        nodeId: '',
        boneId: 'shin',
        property,
        time: 0,
        value: 1,
        easing: { kind: 'linear' },
      })),
      0,
    )
    const pasted = (project: typeof rig) =>
      command.apply(project).tracks.map((track) => track.property)
    expect(pasted(rig)).toEqual(['ikMix', 'ikBend', 'rotation'])
    expect(pasted({ ...rig, ik: [] })).toEqual(['rotation'])
  })

  it('updates frame rate and duration through undoable commands', () => {
    const initial = editor.document.project
    editor.document.execute(SetProjectTimingCommand({ fps: 59.6, duration: 4250.4 }))
    expect(editor.document.project).toMatchObject({ fps: 60, duration: 4250 })
    editor.document.undo()
    expect(editor.document.project).toBe(initial)
  })
})
