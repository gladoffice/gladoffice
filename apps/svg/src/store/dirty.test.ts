import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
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

describe('document dirty state', () => {
  let initial: Project

  beforeEach(() => {
    initial = createDefaultProject()
    useDocumentStore.getState().replaceProject(initial, true)
  })

  it('starts clean and unattached after loading a project', () => {
    const state = useDocumentStore.getState()
    expect(state.isDirty()).toBe(false)
    expect(state.filePath).toBeNull()
    expect(state.fileName).toBeNull()
  })

  it('becomes dirty on the first command', () => {
    useDocumentStore.getState().execute(renameCommand('Edited'))
    expect(useDocumentStore.getState().isDirty()).toBe(true)
  })

  it('is clean again after undoing back to the saved revision', () => {
    useDocumentStore.getState().execute(renameCommand('Edited'))
    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().isDirty()).toBe(false)

    useDocumentStore.getState().redo()
    expect(useDocumentStore.getState().isDirty()).toBe(true)
  })

  it('records the file a save wrote to and clears the dirty flag', () => {
    useDocumentStore.getState().execute(renameCommand('Edited'))
    useDocumentStore.getState().markSaved({ path: '/tmp/demo.svg-editor.json', name: 'demo.svg-editor.json' })

    const state = useDocumentStore.getState()
    expect(state.isDirty()).toBe(false)
    expect(state.filePath).toBe('/tmp/demo.svg-editor.json')
    expect(state.fileName).toBe('demo.svg-editor.json')
  })

  it('treats undoing past the saved revision as dirty again', () => {
    useDocumentStore.getState().execute(renameCommand('First'))
    useDocumentStore.getState().execute(renameCommand('Second'))
    useDocumentStore.getState().markSaved({ path: '/tmp/demo.svg-editor.json', name: 'demo.svg-editor.json' })

    useDocumentStore.getState().undo()
    expect(useDocumentStore.getState().isDirty()).toBe(true)

    useDocumentStore.getState().redo()
    expect(useDocumentStore.getState().isDirty()).toBe(false)
  })

  it('stays dirty when a merged drag continues after a save', () => {
    useDocumentStore.getState().execute(renameCommand('Drag 1', 'scrub'))
    useDocumentStore.getState().markSaved(null)
    expect(useDocumentStore.getState().isDirty()).toBe(false)

    useDocumentStore.getState().execute(renameCommand('Drag 2', 'scrub'))
    expect(useDocumentStore.getState().isDirty()).toBe(true)
  })

  it('marks a redone-then-re-executed branch dirty', () => {
    useDocumentStore.getState().execute(renameCommand('First'))
    useDocumentStore.getState().markSaved(null)
    useDocumentStore.getState().undo()
    useDocumentStore.getState().execute(renameCommand('Other branch'))

    expect(useDocumentStore.getState().isDirty()).toBe(true)
  })

  it('resets to clean when another project replaces the document', () => {
    useDocumentStore.getState().execute(renameCommand('Edited'))
    useDocumentStore.getState().markSaved({ path: '/tmp/demo.svg-editor.json', name: 'demo.svg-editor.json' })
    useDocumentStore.getState().replaceProject(createDefaultProject(), true)

    const state = useDocumentStore.getState()
    expect(state.isDirty()).toBe(false)
    expect(state.filePath).toBeNull()
  })
})
