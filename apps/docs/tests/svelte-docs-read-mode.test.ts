// SPDX-License-Identifier: Apache-2.0
import { beforeEach, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { nativeRetirementDocs } from './helpers/native-retirement-docs'

const { readModeCallbacks } = vi.hoisted(() => ({
  readModeCallbacks: [] as ((value: boolean) => void)[],
}))
vi.mock('../src/web-svelte/Ribbon.svelte', async (importOriginal) => {
  const original = await importOriginal<typeof import('../src/web-svelte/Ribbon.svelte')>()
  return {
    default: ((...args: Parameters<typeof original.default>) => {
      readModeCallbacks.push(args[1].onReadMode)
      return original.default(...args)
    }) as typeof original.default,
  }
})

vi.mock('react', () => {
  throw new Error('The native reading-mode root must not import React')
})

type View = Awaited<ReturnType<typeof nativeRetirementDocs>>

beforeEach(() => {
  readModeCallbacks.length = 0
  // A real pointer entry focuses the iframe even while its activeElement is body.
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
})

function readButton(view: View, entry: 'Ribbon' | 'status bar') {
  if (entry === 'Ribbon') {
    view.target.querySelector<HTMLButtonElement>('[data-ribbon-tab="view"]')!.click()
    flushSync()
  }
  const region = view.target.querySelector(entry === 'Ribbon' ? '.ribbon-body' : '.status-bar')!
  return [...region.querySelectorAll('button')].find(
    (button) => (button.getAttribute('aria-label') ?? button.textContent?.trim()) === 'Read Mode',
  )!
}

function escape(isComposing = false) {
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'Escape',
      bubbles: true,
      cancelable: true,
      isComposing,
    }),
  )
  flushSync()
}

function externalField() {
  const input = document.body.appendChild(document.createElement('input'))
  input.value = 'Shell draft'
  input.focus()
  return input
}

it.each(['Ribbon', 'status bar'] as const)(
  'Docs Read Mode exits with Escape after the %s entry without refocusing',
  async (entry) => {
    const view = await nativeRetirementDocs()
    const { editor } = view.controller
    const original = editor.getJSON()
    editor.commands.insertContent('Reading target')
    editor.commands.setTextSelection({ from: 1, to: 8 })
    flushSync()
    const edited = editor.getJSON()
    const selection = editor.state.selection.toJSON()
    const dirty = view.controller.hasUnsavedChanges
    readButton(view, entry).click()
    flushSync()
    expect(view.controller.readMode).toBe(true)
    expect(editor.view.dom.getAttribute('contenteditable')).toBe('false')
    escape()
    expect(view.controller.readMode).toBe(false)
    expect(view.target.querySelector('.read-mode')).toBeNull()
    expect(editor.view.dom.getAttribute('contenteditable')).toBe('true')
    expect(editor.getJSON()).toEqual(edited)
    expect(editor.state.selection.toJSON()).toEqual(selection)
    expect(view.controller.hasUnsavedChanges).toBe(dirty)
    expect(editor.commands.undo()).toBe(true)
    expect(editor.getJSON()).toEqual(original)
  },
)

it('Docs Read Mode keeps another root reading when Escape exits the focused root', async () => {
  const first = await nativeRetirementDocs()
  const second = await nativeRetirementDocs()
  readButton(first, 'Ribbon').click()
  flushSync()
  readButton(second, 'Ribbon').click()
  flushSync()
  escape()
  expect(first.controller.readMode).toBe(true)
  expect(first.controller.editor.isEditable).toBe(false)
  expect(second.controller.readMode).toBe(false)
  expect(second.controller.editor.isEditable).toBe(true)
})

it('Docs Read Mode ignores composing Escape and preserves the next ordinary Escape', async () => {
  const view = await nativeRetirementDocs()
  readButton(view, 'Ribbon').click()
  flushSync()
  escape(true)
  expect(view.controller.readMode).toBe(true)
  escape()
  expect(view.controller.readMode).toBe(false)
})

it('Docs programmatic Read Mode preserves external focus and ignores external Escape', async () => {
  const view = await nativeRetirementDocs()
  const input = externalField()
  view.controller.setReadMode(true)
  flushSync()
  expect(document.activeElement).toBe(input)
  escape()
  expect(view.controller.readMode).toBe(true)
  expect(document.activeElement).toBe(input)
  expect(input.value).toBe('Shell draft')
})

it('Docs Read Mode does not reclaim focus moved to the shell before controls mount', async () => {
  const view = await nativeRetirementDocs()
  readButton(view, 'Ribbon').click()
  const input = externalField()
  flushSync()
  expect(document.activeElement).toBe(input)
  escape()
  expect(view.controller.readMode).toBe(true)
  expect(document.activeElement).toBe(input)
  expect(input.value).toBe('Shell draft')
})

it('Docs Read Mode does not reclaim focus after its containing document loses focus', async () => {
  const view = await nativeRetirementDocs()
  const previous = document.activeElement
  readButton(view, 'Ribbon').click()
  vi.mocked(document.hasFocus).mockReturnValue(false)
  flushSync()
  expect(view.controller.readMode).toBe(true)
  expect(document.activeElement === previous).toBe(true)
})

it('Docs Read Mode callbacks invoked outside a root interaction preserve external focus', async () => {
  const view = await nativeRetirementDocs()
  readButton(view, 'Ribbon')
  const input = externalField()
  readModeCallbacks.at(-1)!(true)
  flushSync()
  expect(view.controller.readMode).toBe(true)
  expect(document.activeElement === input).toBe(true)
  expect(input.value).toBe('Shell draft')
})
