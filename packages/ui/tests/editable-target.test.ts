// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The one "does the user type here" check (docs/spec/architecture.md, React-free subpaths
// of @gladoffice/ui).
import { afterEach, expect, it } from 'vitest'
import { commitFocusedField, isEditableTarget } from '../src/editable-target'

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

it('a plain element, the document, the window and null do not', () => {
  const root = html('<div><span>text</span></div>')
  expect(isEditableTarget(root.firstElementChild)).toBe(false)
  expect(isEditableTarget(root.querySelector('span')!.firstChild)).toBe(false)
  expect(isEditableTarget(document)).toBe(false)
  expect(isEditableTarget(window)).toBe(false)
  expect(isEditableTarget(null)).toBe(false)
  expect(isEditableTarget(undefined)).toBe(false)
})

it('commitFocusedField leaves a focused field inside the root only', () => {
  const body = html('<div id="a"><input id="in"></div><div id="b"></div>')
  const input = body.querySelector<HTMLInputElement>('#in')!
  let left = 0
  input.addEventListener('blur', () => (left += 1))
  input.focus()
  commitFocusedField(body.querySelector('#b')!)
  expect([document.activeElement, left]).toEqual([input, 0])
  commitFocusedField(body.querySelector('#a')!)
  expect([document.activeElement, left]).toEqual([document.body, 1])
  input.focus()
  commitFocusedField()
  expect(left).toBe(2)
})
