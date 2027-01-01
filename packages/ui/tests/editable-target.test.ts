// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The one "does the user type here" check (docs/spec/architecture.md, React-free subpaths
// of @gladoffice/ui).
import { afterEach, expect, it } from 'vitest'
import { isEditableTarget, isUndoOnSelect } from '../src/editable-target'

afterEach(() => document.body.replaceChildren())

const html = (markup: string): HTMLElement => {
  document.body.innerHTML = markup
  return document.body
}

it('inputs, text areas and selects take typed text', () => {
  const root = html('<input><textarea></textarea><select><option>a</option></select>')
  for (const el of root.children) expect(isEditableTarget(el)).toBe(true)
  expect(isEditableTarget(root.querySelector('option'))).toBe(true)
})

it("the colour field's well and its palette keep their keys, as the colour input did", () => {
  const root = html(
    '<button class="color-well"></button><div class="gcp-palette"><button class="gcp-swatch"></button></div><button class="color-tool"></button>',
  )
  expect(isEditableTarget(root.querySelector('.color-well'))).toBe(true)
  expect(isEditableTarget(root.querySelector('.gcp-swatch'))).toBe(true)
  // a ribbon's split colour tool is a command button
  expect(isEditableTarget(root.querySelector('.color-tool'))).toBe(false)
})

it('a contenteditable host, its children and their text nodes take typed text', () => {
  const root = html(
    '<div contenteditable="true"><p><b>bold</b></p></div><div contenteditable>x</div>',
  )
  const host = root.firstElementChild!
  const bold = root.querySelector('b')!
  expect(isEditableTarget(host)).toBe(true)
  expect(isEditableTarget(bold)).toBe(true)
  expect(isEditableTarget(bold.firstChild)).toBe(true)
  expect(isEditableTarget(root.lastElementChild)).toBe(true)
})

it('contenteditable="false", also inside an editable host, does not', () => {
  const root = html(
    '<div contenteditable="false"><span>a</span></div><div contenteditable><span contenteditable="false"><i>b</i></span></div>',
  )
  expect(isEditableTarget(root.firstElementChild)).toBe(false)
  expect(isEditableTarget(root.querySelector('span'))).toBe(false)
  expect(isEditableTarget(root.querySelector('i'))).toBe(false)
})

it('the shared Select counts as a select: its trigger takes typed letters', () => {
  const root = html('<button role="combobox"><span>Apple</span></button>')
  expect(isEditableTarget(root.firstElementChild)).toBe(true)
  expect(isEditableTarget(root.querySelector('span'))).toBe(true)
})

it('Undo and Redo keys on a Select are the editor’s, its other keys and those of a field are not', () => {
  const root = html('<button role="combobox"><b>Apple</b></button><input role="combobox">')
  const on = (el: Element, init: KeyboardEventInit) => {
    const event = new KeyboardEvent('keydown', { ctrlKey: true, ...init })
    Object.defineProperty(event, 'target', { value: el })
    return isUndoOnSelect(event)
  }
  const select = root.querySelector('b')!
  expect(on(select, { key: 'z' })).toBe(true)
  expect(on(select, { key: 'Z', shiftKey: true })).toBe(true)
  expect(on(select, { key: 'y' })).toBe(true)
  // a Russian layout: the letter by its key's place
  expect(on(select, { key: 'я', code: 'KeyZ' })).toBe(true)
  expect(on(select, { key: 'z', ctrlKey: false })).toBe(false)
  expect(on(select, { key: 'z', altKey: true })).toBe(false)
  expect(on(select, { key: 'a' })).toBe(false)
  expect(on(root.querySelector('input')!, { key: 'z' })).toBe(false)
})

it("an open Select's rows count too: they take type-ahead letters, Space, arrows and Escape", () => {
  const root = html(
    '<div role="listbox"><button role="option">Apple</button><div role="group"><button role="option"><b>Pear</b></button></div></div>',
  )
  expect(isEditableTarget(root.querySelector('[role="option"]'))).toBe(true)
  expect(isEditableTarget(root.querySelector('b'))).toBe(true)
  expect(isEditableTarget(root.firstElementChild)).toBe(true)
})

it('the clipboard target is not a place to type', () => {
  const root = html('<textarea data-clipboard-target></textarea>')
  expect(isEditableTarget(root.firstElementChild)).toBe(false)
})

it('a plain element, the document, the window and null do not', () => {
  const root = html('<div><span>text</span></div>')
  expect(isEditableTarget(root.firstElementChild)).toBe(false)
  expect(isEditableTarget(root.querySelector('span')!.firstChild)).toBe(false)
  expect(isEditableTarget(document)).toBe(false)
  expect(isEditableTarget(window)).toBe(false)
  expect(isEditableTarget(null)).toBe(false)
  expect(isEditableTarget(undefined)).toBe(false)
})
