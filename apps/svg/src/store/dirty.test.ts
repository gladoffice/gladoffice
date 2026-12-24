// SPDX-License-Identifier: Apache-2.0
import { beforeEach, describe, expect, it } from 'vitest'
import { documentEdits } from '@gladoffice/platform/document-edits'
import { createDefaultProject } from '../model/factories'
import type { Project } from '../model/types'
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

describe('document dirty state', () => {
  let initial: Project

  beforeEach(() => {
    initial = createDefaultProject()
    editor.document.replaceProject(initial, true)
  })

  it('starts clean after loading a project', () => {
    expect(editor.document.isDirty()).toBe(false)
  })

  it('becomes dirty on the first command', () => {
    editor.document.execute(renameCommand('Edited'))
    expect(editor.document.isDirty()).toBe(true)
  })

  it('is clean again after undoing back to the saved revision', () => {
    editor.document.execute(renameCommand('Edited'))
    editor.document.undo()
    expect(editor.document.isDirty()).toBe(false)

    editor.document.redo()
    expect(editor.document.isDirty()).toBe(true)
  })

  it('a save clears the dirty flag', () => {
    editor.document.execute(renameCommand('Edited'))
    editor.document.markSaved()

    expect(editor.document.isDirty()).toBe(false)
  })

  it('stays dirty when the save captured an earlier revision', () => {
    editor.document.execute(renameCommand('Saved'))
    const captured = editor.document.historyRevision
    editor.document.execute(renameCommand('Typed during the write'))
    editor.document.markSaved(captured)

    expect(editor.document.isDirty()).toBe(true)
  })

  it('an undo back to the saved state while a save writes keeps the tab unsaved', () => {
    // every change is a new revision, an undo too, and a save is none (docs/spec/shell.md,
    // Save state)
    const reports: number[] = []
    editor.document.edits = documentEdits({ onEdit: (rev) => reports.push(rev), onDirty() {} })
    editor.document.execute(renameCommand('First'))
    editor.document.execute(renameCommand('Second'))
    editor.document.undo()
    editor.document.undo()
    editor.document.markSaved()

    expect(reports).toEqual([1, 2, 3, 4])
  })

  it('treats undoing past the saved revision as dirty again', () => {
    editor.document.execute(renameCommand('First'))
    editor.document.execute(renameCommand('Second'))
    editor.document.markSaved()

    editor.document.undo()
    expect(editor.document.isDirty()).toBe(true)

    editor.document.redo()
    expect(editor.document.isDirty()).toBe(false)
  })

  it('stays dirty when a merged drag continues after a save', () => {
    editor.document.execute(renameCommand('Drag 1', 'scrub'))
    editor.document.markSaved()
    expect(editor.document.isDirty()).toBe(false)

    editor.document.execute(renameCommand('Drag 2', 'scrub'))
    expect(editor.document.isDirty()).toBe(true)
  })

  it('marks a redone-then-re-executed branch dirty', () => {
    editor.document.execute(renameCommand('First'))
    editor.document.markSaved()
    editor.document.undo()
    editor.document.execute(renameCommand('Other branch'))

    expect(editor.document.isDirty()).toBe(true)
  })

  it('resets to clean when another project replaces the document', () => {
    editor.document.execute(renameCommand('Edited'))
    editor.document.markSaved()
    editor.document.replaceProject(createDefaultProject(), true)

    expect(editor.document.isDirty()).toBe(false)
  })
})
