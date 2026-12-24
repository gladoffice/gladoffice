// SPDX-License-Identifier: Apache-2.0
// The editor's path operations (docs/spec/svg-effects.md, Path operations).
import { fireEvent, render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import PathSection from '../components/PropertiesPanel/PathSection.svelte'
import { createBlankProject, createPath } from '../model/factories'
import type { Project } from '../model/types'
import { Editor, editorContext } from './editor.svelte'
import {
  offsetSelectedPaths,
  reverseSelectedPaths,
  simplifySelectedPaths,
} from './path-ops-actions'

afterEach(() => document.body.replaceChildren())

function editorWith(d: string): Editor {
  const editor = new Editor()
  const path = createPath({ id: 'p', d })
  const project: Project = { ...createBlankProject(), nodes: { p: path }, rootIds: ['p'] }
  editor.document.replaceProject(project, true)
  editor.selection.select(['p'])
  return editor
}

const d = (editor: Editor) => (editor.document.project.nodes.p as { d: string }).d

describe('path operations in the editor', () => {
  it('Reverse Path Direction and Simplify Path edit the selected paths as undo steps', () => {
    const editor = editorWith('M0 0 L10 0.1 L20 0')
    reverseSelectedPaths(editor)
    expect(d(editor)).toBe('M20 0 L10 0.1 L0 0')
    simplifySelectedPaths(editor)
    expect(d(editor)).toBe('M20 0 L0 0')
    editor.document.undo()
    expect(d(editor)).toBe('M20 0 L10 0.1 L0 0')
  })

  it('Offset path offsets the selected path as one undo step and names why it refuses', async () => {
    const editor = editorWith('M0 0 L10 0 L10 10 L0 10 Z')
    const view = render(PathSection, {
      props: { project: editor.document.project, nodes: [editor.document.project.nodes.p!] },
      context: editorContext(editor),
    })
    expect(await offsetSelectedPaths(editor, 2, { join: 'miter' })).toBeNull()
    expect(d(editor)).toMatch(/-2 -2/)
    editor.document.undo()
    expect(d(editor)).toBe('M0 0 L10 0 L10 10 L0 10 Z')
    expect(await offsetSelectedPaths(editor, -20, { join: 'round' })).toEqual({
      name: 'Path',
      reason: 'empty',
    })
    expect(d(editor)).toBe('M0 0 L10 0 L10 10 L0 10 Z')
    // the panel says the same in words, under its button
    const input = view.getByRole('spinbutton', { name: 'Offset' }) as HTMLInputElement
    fireEvent.focus(input)
    input.value = '-20'
    fireEvent.input(input)
    fireEvent.blur(input)
    flushSync()
    fireEvent.click(view.getByRole('button', { name: 'Offset path' }))
    await vi.waitFor(() => {
      expect(view.container.querySelector('.path-offset-refused')?.textContent).toMatch(
        /nothing of “Path” would be left/,
      )
    })
  })

  it('Offset path names the path the clipper fails on, and changes nothing', async () => {
    // a wavy outline polygon-clipping cannot sweep with bevels ("Unable to complete output ring")
    const n = 23
    const at = (i: number) => {
      const t = (i / n) * Math.PI * 2
      const r = 71 + 20 * Math.sin(t * 17) + 5 * Math.sin(t * 61)
      return `${400 + r * Math.cos(t)} ${400 + r * Math.sin(t)}`
    }
    let wavy = `M${at(0)}`
    for (let i = 0; i < n; i++) wavy += `C${at(i + 1 / 3)} ${at(i + 2 / 3)} ${at(i + 1)}`
    const editor = editorWith(wavy + 'Z')
    expect(await offsetSelectedPaths(editor, -3, { join: 'bevel' })).toEqual({
      name: 'Path',
      reason: 'unreadable',
    })
    expect(d(editor)).toBe(wavy + 'Z')
  })

  it('Break at point and Join end points act on the selected anchors', () => {
    const editor = editorWith('M0 0 L10 0 L20 0')
    const view = render(PathSection, {
      props: { project: editor.document.project, nodes: [editor.document.project.nodes.p!] },
      context: editorContext(editor),
    })
    const button = (name: string) => view.getByRole('button', { name }) as HTMLButtonElement
    expect(button('Break at point').disabled).toBe(true)
    editor.nodeEdit.select([{ nodeId: 'p', subpath: 0, index: 1 }])
    flushSync()
    expect(button('Break at point').disabled).toBe(false)
    fireEvent.click(button('Break at point'))
    flushSync()
    expect(d(editor)).toBe('M0 0 L10 0 M10 0 L20 0')
    editor.nodeEdit.select([
      { nodeId: 'p', subpath: 0, index: 1 },
      { nodeId: 'p', subpath: 1, index: 0 },
    ])
    flushSync()
    fireEvent.click(button('Join end points'))
    flushSync()
    expect(d(editor)).toBe('M0 0 L10 0 L20 0')
  })
})
