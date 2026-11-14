// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import { SetProjectTimingCommand } from './project-commands'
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

  it('updates frame rate and duration through undoable commands', () => {
    const initial = editor.document.project
    editor.document.execute(SetProjectTimingCommand({ fps: 59.6, duration: 4250.4 }))
    expect(editor.document.project).toMatchObject({ fps: 60, duration: 4250 })
    editor.document.undo()
    expect(editor.document.project).toBe(initial)
  })
})
