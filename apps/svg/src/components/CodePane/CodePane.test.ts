// SPDX-License-Identifier: Apache-2.0
// Code mode's pane (docs/spec/svg-editor.md, Code mode).
import { EditorView } from '@codemirror/view'
import { render } from '@testing-library/svelte'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { serializeSvgFile } from '../../io/svg-file'
import { createDefaultProject } from '../../model/factories'
import { Editor, editorContext } from '../../store/editor.svelte'
import { enterMode } from '../../store/mode'
import { ReplaceProjectCommand } from '../../utils/file-operations'
import CodePane from './CodePane.svelte'

afterEach(() => document.body.replaceChildren())

const PLAIN =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="10" height="10"/></svg>'

async function setup() {
  const editor = new Editor({ project: { ...createDefaultProject(), name: 'Drawing' } })
  enterMode(editor, 'code')
  const view = render(CodePane, { context: editorContext(editor) })
  // the field comes with Code & Text's entry, loaded on use
  const host = await vi.waitFor(
    () => {
      const editorElement = view.container.querySelector<HTMLElement>('.cm-editor')
      if (!editorElement) throw new Error('the code field is not there yet')
      return editorElement
    },
    { timeout: 20_000 },
  )
  const field = EditorView.findFromDOM(host)!
  const text = () => field.state.doc.toString()
  const type = (markup: string) => {
    field.dispatch({ changes: { from: 0, to: field.state.doc.length, insert: markup } })
    flushSync()
  }
  const button = (command: string) =>
    view.container.querySelector<HTMLButtonElement>(`[data-command="svg.code.${command}"]`)!
  return { editor, view, text, type, button, field }
}

describe('the code pane', () => {
  it('the pane shows what Save writes and follows an undo', async () => {
    const { editor, text, view } = await setup()
    const before = editor.document.project
    expect(view.getByRole('region', { name: 'Code' })).toBeTruthy()
    expect(text()).toBe(serializeSvgFile(before))
    editor.document.execute(ReplaceProjectCommand({ ...before, width: 321 }, 'test'))
    await vi.waitFor(() => expect(text()).toContain('width="321"'))
    editor.document.undo()
    await vi.waitFor(() => expect(text()).toBe(serializeSvgFile(before)))
  })

  it('Apply replaces the drawing in one undo step', async () => {
    const { editor, type, button } = await setup()
    const before = editor.document.project
    expect(button('apply').disabled).toBe(true)
    type(PLAIN)
    button('apply').click()
    flushSync()
    expect(editor.document.project).toMatchObject({ name: 'Drawing', width: 64, height: 48 })
    editor.document.undo()
    expect(editor.document.project).toBe(before)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('invalid markup shows the error and changes nothing', async () => {
    const { editor, type, button, view } = await setup()
    const before = editor.document.project
    type('<svg xmlns="http://www.w3.org/2000/svg"><rect></svg>')
    button('apply').click()
    flushSync()
    expect(view.getByRole('alert').textContent).toMatch(/^Nothing changed: \S/)
    expect(editor.document.project).toBe(before)
    expect(editor.document.canUndo()).toBe(false)
  })

  it('unapplied edits are marked and kept across a canvas edit', async () => {
    const { editor, type, button, text, view } = await setup()
    type(PLAIN)
    expect(view.getByText('Not applied')).toBeTruthy()
    editor.document.execute(
      ReplaceProjectCommand({ ...editor.document.project, width: 99 }, 'test'),
    )
    await new Promise((resolve) => setTimeout(resolve, 300))
    expect(text()).toBe(PLAIN)
    button('discard').click()
    flushSync()
    expect(text()).toContain('width="99"')
    expect(view.queryByText('Not applied')).toBeNull()
  })

  it('typing taken back after a canvas edit catches up with the drawing', async () => {
    const { editor, type, text } = await setup()
    const shown = text()
    type(PLAIN)
    editor.document.execute(
      ReplaceProjectCommand({ ...editor.document.project, width: 77 }, 'test'),
    )
    await new Promise((resolve) => setTimeout(resolve, 300))
    type(shown)
    await vi.waitFor(() => expect(text()).toContain('width="77"'))
  })

  it('a canvas edit keeps the cursor on its line', async () => {
    const { editor, text, field } = await setup()
    const before = text().split('\n')
    const project = { ...editor.document.project, width: 321 }
    const after = serializeSvgFile(project).split('\n')
    const changed = before.flatMap((line, i) => (line === after[i] ? [] : [i]))
    expect(before.length).toBe(after.length)
    // a line that stays, between the first and the last changed one
    const kept = before.findIndex(
      (line, i) => i > changed[0]! && i < changed.at(-1)! && line === after[i] && line.length > 2,
    )
    expect(kept).toBeGreaterThan(0)
    const line = field.state.doc.line(kept + 1)
    field.dispatch({ selection: { anchor: line.from + 2 } })
    editor.document.execute(ReplaceProjectCommand(project, 'test'))
    await vi.waitFor(() => expect(text()).toContain('width="321"'))
    const head = field.state.selection.main.head
    expect(field.state.doc.lineAt(head).number).toBe(kept + 1)
    expect(head - field.state.doc.lineAt(head).from).toBe(2)
  })

  it('undo in the pane on a Russian layout never reaches the drawing', async () => {
    const { field } = await setup()
    const heard: string[] = []
    const hear = (event: KeyboardEvent) => void heard.push(event.code)
    document.body.addEventListener('keydown', hear)
    for (const [key, code] of [
      ['я', 'KeyZ'],
      ['н', 'KeyY'],
      ['ы', 'KeyS'],
    ])
      field.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { key, code, ctrlKey: true, bubbles: true }),
      )
    document.body.removeEventListener('keydown', hear)
    expect(heard).toEqual(['KeyS'])
  })

  it('undo in the pane after Discard never mixes two texts', async () => {
    const { type, button, text, field } = await setup()
    const shown = text()
    type(PLAIN)
    button('discard').click()
    flushSync()
    field.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true }),
    )
    expect(text()).toBe(shown)
  })
})
