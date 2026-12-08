// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import UnitField from '../src/svelte/UnitField.svelte'

// docs/spec/shell.md, UI consistency › Units inside number fields
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

function render(props: Record<string, unknown> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const onCommit = vi.fn()
  const component = mount(UnitField, {
    target,
    props: { value: 12, unit: 'pt', label: 'Font size', onCommit, ...props },
  })
  dispose.push(() => void unmount(component))
  flushSync()
  const field = target.querySelector('input')!
  return { target, field, onCommit }
}
function type(field: HTMLInputElement, text: string) {
  field.value = text
  field.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
}
function key(field: HTMLInputElement, key: string) {
  field.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  flushSync()
}

it('the unit sits inside the field, muted, and describes it', () => {
  const { target, field } = render({ attrs: { 'data-command': 'x.size' } })
  const unit = target.querySelector('.gladoffice-unit')!
  expect(unit.textContent).toBe('pt')
  expect(field.value).toBe('12')
  expect(field.getAttribute('aria-label')).toBe('Font size')
  expect(field.getAttribute('aria-describedby')).toBe(unit.id)
  expect(field.dataset.command).toBe('x.size')
  // the unit is drawn after the field, in the same box, and is not part of the text
  expect(unit.parentElement).toBe(field.parentElement)
  expect(field.value).not.toContain('pt')
})

// the drawn gap: e2e/web/unit-gap.spec.ts
it("the box's room for a letter unit adds a space, for °, % and × none", () => {
  const room = (unit: string) =>
    (render({ unit }).field.parentElement as HTMLElement).style.getPropertyValue('--unit-room')
  for (const unit of ['px', 'pt', 'cm', 'ms']) expect(room(unit), unit).toContain('0.25em')
  for (const unit of ['°', '%', '×']) expect(room(unit), unit).not.toContain('em')
})

it('a hint of the field adds to the unit in its description', () => {
  const { target, field } = render({ attrs: { 'aria-describedby': 'hint' } })
  const unit = target.querySelector('.gladoffice-unit')!
  expect(field.getAttribute('aria-describedby')).toBe(`${unit.id} hint`)
})

it('a typed value with a unit converts to the field unit', () => {
  const { field, onCommit } = render({ unit: 'px', value: 10 })
  type(field, '12pt')
  key(field, 'Enter')
  expect(onCommit).toHaveBeenLastCalledWith(16)
  type(field, '12磅')
  field.dispatchEvent(new FocusEvent('blur'))
  flushSync()
  expect(onCommit).toHaveBeenLastCalledWith(16)
})

it('an unreadable value or Escape goes back; the range clamps; arrows step', () => {
  const { field, onCommit } = render({ min: 1, max: 400 })
  type(field, '2em')
  key(field, 'Enter')
  expect(onCommit).not.toHaveBeenCalled()
  expect(field.value).toBe('12')
  type(field, '13')
  key(field, 'Escape')
  expect(field.value).toBe('12')
  type(field, '999')
  key(field, 'Enter')
  expect(onCommit).toHaveBeenLastCalledWith(400)
  key(field, 'ArrowUp')
  expect(onCommit).toHaveBeenLastCalledWith(13)
})

it('a live field typed to a refused value or Escape goes back to the value before typing', () => {
  const oninput = vi.fn()
  const { field, onCommit } = render({ value: 10, unit: 'px', oninput })
  for (const text of ['1', '12', '12e', '12em']) type(field, text)
  expect(oninput).toHaveBeenLastCalledWith(12)
  key(field, 'Enter')
  expect(onCommit).not.toHaveBeenCalled()
  expect(oninput).toHaveBeenLastCalledWith(10)
  type(field, '15')
  key(field, 'Escape')
  expect(oninput).toHaveBeenLastCalledWith(10)
  // nothing sent live, nothing to undo
  oninput.mockClear()
  type(field, 'abc')
  key(field, 'Escape')
  expect(oninput).not.toHaveBeenCalled()
  // an empty field (an inherited value) goes back to empty
  const empty = render({ value: null, allowEmpty: true, oninput })
  type(empty.field, '12')
  key(empty.field, 'Escape')
  expect(empty.onCommit).toHaveBeenLastCalledWith(null)
})

it('a refused value typed and committed in one task still goes back', () => {
  const { field, onCommit } = render()
  field.value = 'abc'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new FocusEvent('blur'))
  flushSync()
  expect(onCommit).not.toHaveBeenCalled()
  expect(field.value).toBe('12')
})

it('an empty value shows an empty field and commits null only when allowed', () => {
  const { field, onCommit } = render({ value: null, allowEmpty: true })
  expect(field.value).toBe('')
  type(field, '5')
  type(field, '')
  key(field, 'Enter')
  expect(onCommit).not.toHaveBeenCalled() // still empty: nothing changed
  const other = render({ value: 3, allowEmpty: true })
  type(other.field, '')
  key(other.field, 'Enter')
  expect(other.onCommit).toHaveBeenLastCalledWith(null)
})
