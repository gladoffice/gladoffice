// SPDX-License-Identifier: Apache-2.0
// Pastes before the code that reads them is in (docs/spec/docs-native-clipboard.md, Loading).
import { flushSync } from 'svelte'
import { beforeEach, expect, it, vi } from 'vitest'
import { pasteCode } from '../src/renderer/paste-queue'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const { load } = pasteCode
let arrive: () => void
let fails = false
beforeEach(() => {
  fails = false
  pasteCode.now = null
  const gate = new Promise<void>((resolve) => (arrive = resolve))
  vi.spyOn(pasteCode, 'load').mockImplementation(() => gate.then(() => (fails ? null : load())))
})

async function open(text = '') {
  const { controller, key } = await nativeRetirementDocs({ early: true })
  const { editor } = controller
  if (text) editor.commands.insertContent(text)
  const paste = (html: string, plain = 'plain') => {
    const event = new Event('paste', { bubbles: true, cancelable: true })
    const data: Record<string, string> = { 'text/html': html, 'text/plain': plain }
    // a browser empties the event's data once its handlers have run
    let live = true
    Object.defineProperty(event, 'clipboardData', {
      value: { getData: (type: string) => (live && data[type]) || '', files: [], items: [] },
    })
    editor.view.dom.dispatchEvent(event)
    live = false
    flushSync()
    return event
  }
  const type = (typed: string) => editor.view.dispatch(editor.state.tr.insertText(typed))
  const ready = async (expected: string) => {
    arrive()
    await vi.waitFor(() => expect(editor.state.doc.textContent).toBe(expected), 5000)
    flushSync()
  }
  return { editor, key, paste, type, ready }
}
const b = (text: string) => `<b>${text}</b>`

it('an early paste is kept and lands before text typed after it, as one Undo step', async () => {
  const { editor, paste, type, ready } = await open('A')
  expect(paste(b('one')).defaultPrevented).toBe(true)
  expect(editor.state.doc.textContent).toBe('A')
  type('x')
  type('y')
  await ready('Aonexy')
  expect(editor.isActive('bold')).toBe(false)
  type('z')
  expect(editor.state.doc.textContent).toBe('Aonexyz')
  editor.commands.undo()
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('Axy')
})

it('two early pastes keep their order, each its own Undo step', async () => {
  const { editor, paste, type, ready } = await open('A')
  paste(b('1'))
  paste('', '2')
  type('x')
  paste(b('3'))
  await ready('A12x3')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('A12x')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('A1x')
  editor.commands.undo()
  expect(editor.state.doc.textContent).toBe('Ax')
})

it('an early paste takes the place of the selection, once', async () => {
  const { editor, paste, ready } = await open('ABCD')
  editor.commands.setTextSelection({ from: 2, to: 4 })
  paste(b('1'))
  paste(b('2'))
  await ready('A12D')
})

it('text typed over the selection stays, after the paste', async () => {
  const { editor, paste, type, ready } = await open('ABCD')
  editor.commands.setTextSelection({ from: 2, to: 4 })
  paste(b('1'))
  type('x')
  await ready('A1xD')
})

it('a caret that has moved on stays where it is', async () => {
  const { editor, paste, ready, type } = await open('ABCD')
  paste(b('1'))
  editor.commands.setTextSelection(2)
  await ready('ABCD1')
  type('x')
  expect(editor.state.doc.textContent).toBe('AxBCD1')
})

it('Undo while an early paste waits takes it back', async () => {
  const { editor, key, paste, ready } = await open('A')
  paste(b('1'))
  paste(b('2'))
  expect(key('KeyZ', 'z', { ctrlKey: true }).defaultPrevented).toBe(true)
  await ready('A1')
  expect(editor.state.doc.textContent).toBe('A1')
})

it('an early paste does not enter another document', async () => {
  const { editor, paste } = await open('A')
  paste(b('1'))
  editor.commands.setContent({ type: 'doc', content: [{ type: 'docParagraph' }] })
  arrive()
  await pasteCode.load()
  await new Promise((resolve) => setTimeout(resolve))
  expect(editor.state.doc.textContent).toBe('')
})

it('without the code an early paste is its plain text', async () => {
  const { paste, ready } = await open('A')
  fails = true
  paste(b('rich'), 'plain')
  await ready('Aplain')
})
