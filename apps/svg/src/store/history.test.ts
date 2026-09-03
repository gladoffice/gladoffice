import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
import { SetNodePropsCommand } from './commands'
import type { Command } from './commands'
import { useDocumentStore } from './document'

function renameCommand(name: string, mergeKey?: string): Command {
  return {
    label: `Rename to ${name}`,
    mergeKey,
    apply(project) {
      return { ...project, name }
    },
    invert(preApplyProject) {
      return preApplyProject
    },
  }
}

describe('document command history', () => {
  let initial: Project

  beforeEach(() => {
    initial = createDefaultProject()
    useDocumentStore.getState().replaceProject(initial, true)
  })

  it('executes, undoes, and redoes commands', () => {
    const store = useDocumentStore.getState()
    store.execute(renameCommand('Edited'))

    expect(useDocumentStore.getState().project.name).toBe('Edited')
    expect(useDocumentStore.getState().canUndo()).toBe(true)
    expect(useDocumentStore.getState().canRedo()).toBe(false)

    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
    expect(useDocumentStore.getState().canRedo()).toBe(true)

    useDocumentStore.getState().redo()
    expect(useDocumentStore.getState().project.name).toBe('Edited')
  })

  it('coalesces consecutive commands with the same merge key', () => {
    const store = useDocumentStore.getState()
    store.execute(renameCommand('Edit 1', 'name-scrub'))
    useDocumentStore.getState().execute(renameCommand('Edit 2', 'name-scrub'))

    expect(useDocumentStore.getState().project.name).toBe('Edit 2')
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project.name).toBe(initial.name)
    expect(useDocumentStore.getState().canUndo()).toBe(false)

    useDocumentStore.getState().redo()
    expect(useDocumentStore.getState().project.name).toBe('Edit 2')
  })

  it('keeps commands with different merge keys as separate entries', () => {
    const store = useDocumentStore.getState()
    store.execute(renameCommand('First', 'first'))
    useDocumentStore.getState().execute(renameCommand('Second', 'second'))

    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project.name).toBe('First')
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project.name).toBe(initial.name)
  })

  it('clears redo history after a new command', () => {
    useDocumentStore.getState().execute(renameCommand('First'))
    useDocumentStore.getState().undo()
    useDocumentStore.getState().execute(renameCommand('Replacement'))

    expect(useDocumentStore.getState().canRedo()).toBe(false)
  })

  it('updates multiple nodes through SetNodePropsCommand', () => {
    const rectIds = Object.values(initial.nodes)
      .filter((node) => node.type === 'rect')
      .map((node) => node.id)
    const originalNodes = initial.nodes
    useDocumentStore.getState().execute(SetNodePropsCommand(rectIds, {
      opacity: 0.4,
      transform: { x: 42 },
    }))

    for (const id of rectIds) {
      expect(useDocumentStore.getState().project.nodes[id]).toMatchObject({
        opacity: 0.4,
        transform: { x: 42 },
      })
      expect(useDocumentStore.getState().project.nodes[id]).not.toBe(originalNodes[id])
    }
    expect(initial.nodes).toBe(originalNodes)

    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().project).toBe(initial)
  })
})
