import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import { useDocumentStore } from './document'
import { SetProjectTimingCommand } from './project-commands'
import { PasteKeyframesCommand } from './timeline-commands'

describe('timeline commands', () => {
  beforeEach(() => {
    useDocumentStore.getState().replaceProject(createDefaultProject(), true)
  })

  it('pastes keyframes at the playhead with values and easings intact', () => {
    const project = useDocumentStore.getState().project
    const nodeId = project.rootIds[0]
    const command = PasteKeyframesCommand([
      { nodeId, property: 'x', time: 100, value: 12, easing: { kind: 'hold' } },
      { nodeId, property: 'x', time: 250, value: 42, easing: { kind: 'linear' } },
    ], 1000)
    useDocumentStore.getState().execute(command)

    expect(useDocumentStore.getState().project.tracks[0].keyframes).toMatchObject([
      { id: command.pastedIds[0], time: 1000, value: 12, easing: { kind: 'hold' } },
      { id: command.pastedIds[1], time: 1150, value: 42, easing: { kind: 'linear' } },
    ])
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project.tracks).toEqual([])
  })

  it('updates frame rate and duration through undoable commands', () => {
    const initial = useDocumentStore.getState().project
    useDocumentStore.getState().execute(SetProjectTimingCommand({ fps: 59.6, duration: 4250.4 }))
    expect(useDocumentStore.getState().project).toMatchObject({ fps: 60, duration: 4250 })
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
  })
})
