// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject, createRect } from '../model/factories'
import type { Project } from '../model/types'
import { forAll, SetNodePropsCommand } from './commands'
import { AddNodeCommand, RemoveNodesCommand } from './structure-commands'
import type { Command } from './commands'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
})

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
    editor.document.replaceProject(initial, true)
  })

  it('executes, undoes, and redoes commands', () => {
    const store = editor.document
    store.execute(renameCommand('Edited'))

    expect(editor.document.project.name).toBe('Edited')
    expect(editor.document.canUndo()).toBe(true)
    expect(editor.document.canRedo()).toBe(false)

    editor.document.undo()
    expect(editor.document.project).toBe(initial)
    expect(editor.document.canRedo()).toBe(true)

    editor.document.redo()
    expect(editor.document.project.name).toBe('Edited')
  })

  it('coalesces consecutive commands with the same merge key', () => {
    const store = editor.document
    store.execute(renameCommand('Edit 1', 'name-scrub'))
    editor.document.execute(renameCommand('Edit 2', 'name-scrub'))

    expect(editor.document.project.name).toBe('Edit 2')
    editor.document.undo()
    expect(editor.document.project.name).toBe(initial.name)
    expect(editor.document.canUndo()).toBe(false)

    editor.document.redo()
    expect(editor.document.project.name).toBe('Edit 2')
  })

  it('keeps commands with different merge keys as separate entries', () => {
    const store = editor.document
    store.execute(renameCommand('First', 'first'))
    editor.document.execute(renameCommand('Second', 'second'))

    editor.document.undo()
    expect(editor.document.project.name).toBe('First')
    editor.document.undo()
    expect(editor.document.project.name).toBe(initial.name)
  })

  it('clears redo history after a new command', () => {
    editor.document.execute(renameCommand('First'))
    editor.document.undo()
    editor.document.execute(renameCommand('Replacement'))

    expect(editor.document.canRedo()).toBe(false)
  })

  it('undo and redo leave no layer selected that is gone', () => {
    const { document, selection } = editor
    const kept = initial.rootIds[0]!
    document.execute(AddNodeCommand(createRect({ id: 'new' })))
    selection.select([kept, 'new'])
    document.undo()
    expect(selection.selectedIds).toEqual([kept])
    document.redo()
    // still there: the selection stays the same object
    const before = selection.selectedIds
    document.execute(RemoveNodesCommand(['new']))
    document.undo()
    expect(selection.selectedIds).toBe(before)
    selection.select(['new'])
    document.redo()
    expect(selection.selectedIds).toEqual([])
  })

  it('updates multiple nodes through SetNodePropsCommand', () => {
    const rectIds = Object.values(initial.nodes)
      .filter((node) => node.type === 'rect')
      .map((node) => node.id)
    const originalNodes = initial.nodes
    editor.document.execute(
      SetNodePropsCommand(rectIds, forAll({ opacity: 0.4, transform: { x: 42 } })),
    )

    for (const id of rectIds) {
      expect(editor.document.project.nodes[id]).toMatchObject({
        opacity: 0.4,
        transform: { x: 42 },
      })
      expect(editor.document.project.nodes[id]).not.toBe(originalNodes[id])
    }
    expect(initial.nodes).toBe(originalNodes)

    editor.document.undo()
    expect(editor.document.project).toBe(initial)
  })
})
