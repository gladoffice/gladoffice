// SPDX-License-Identifier: Apache-2.0
// The document's one change path (docs/spec/agent-rpc.md, One save contract): every change,
// undo and redo included, leaves it unsaved until the host's save counter says otherwise.
import { beforeEach, describe, expect, it } from 'vitest'
import { createDefaultProject } from '../model/factories'
import type { Command } from './commands'
import { Editor } from './editor.svelte'

let editor = new Editor()
beforeEach(() => {
  editor = new Editor()
  editor.document.replaceProject(createDefaultProject(), true)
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

describe('document unsaved state', () => {
  it('starts saved after loading a project', () => {
    expect(editor.document.unsaved).toBe(false)
  })

  it('every change, undo and redo is heard once and leaves the document unsaved', () => {
    let heard = 0
    editor.document.onChange = () => (heard += 1)
    editor.document.execute(renameCommand('Edited'))
    expect(editor.document.unsaved).toBe(true)
    editor.document.markSaved()
    // back to the opened project: a change all the same (Codex r11 P3)
    editor.document.undo()
    expect(editor.document.unsaved).toBe(true)
    editor.document.redo()
    expect(heard).toBe(3)
  })

  it('a change that changes nothing is none', () => {
    let heard = 0
    editor.document.onChange = () => (heard += 1)
    editor.document.execute({
      label: 'Nothing',
      apply: (project) => project,
      invert: (project) => project,
    })
    expect(heard).toBe(0)
    expect(editor.document.unsaved).toBe(false)
  })

  it('a merged drag that continues after a save is unsaved again', () => {
    editor.document.execute(renameCommand('Drag 1', 'scrub'))
    editor.document.markSaved()
    expect(editor.document.unsaved).toBe(false)
    editor.document.execute(renameCommand('Drag 2', 'scrub'))
    expect(editor.document.unsaved).toBe(true)
  })

  it('another project loaded in its place starts saved', () => {
    editor.document.execute(renameCommand('Edited'))
    editor.document.replaceProject(createDefaultProject(), true)
    expect(editor.document.unsaved).toBe(false)
    expect(editor.document.canUndo()).toBe(false)
  })
})
