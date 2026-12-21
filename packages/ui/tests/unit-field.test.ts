// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount, type ComponentProps } from 'svelte'
import { onPressOutside } from '../src/popover-dismiss'
import { createComponentProps } from '../src/svelte/component-props.svelte'
import UnitField from '../src/svelte/UnitField.svelte'

// docs/spec/shell.md, UI consistency › Units inside number fields
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

function render(given: Record<string, unknown> = {}) {
  const target = document.body.appendChild(document.createElement('div'))
  const onCommit = vi.fn()
  const props = createComponentProps<ComponentProps<typeof UnitField>>({
    value: 12,
    unit: 'pt',
    label: 'Font size',
    onCommit,
    ...given,
  })
  const component = mount(UnitField, { target, props })
  dispose.push(() => void unmount(component))
  flushSync()
  const field = target.querySelector('input')!
  return { target, field, onCommit, props }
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

it('a refused value typed and committed in one task still goes back', () => {
  const { field, onCommit } = render()
  field.value = 'abc'
  field.dispatchEvent(new Event('input', { bubbles: true }))
  field.dispatchEvent(new FocusEvent('blur'))
  flushSync()
  expect(onCommit).not.toHaveBeenCalled()
  expect(field.value).toBe('12')
})

// docs/spec/shell.md, When a typed value applies; the editors: e2e/web/typed-fields.spec.ts
const press = (target: EventTarget) => {
  target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
  flushSync()
}

it('a press outside applies the typed value before the press selects something else', () => {
  let selected = 'A'
  const commits: string[] = []
  const { field } = render({
    onCommit: (n: number) => commits.push(`${selected}=${n}`),
  })
  const canvas = document.body.appendChild(document.createElement('div'))
  canvas.addEventListener('pointerdown', () => (selected = 'B'))
  field.focus()
  type(field, '48')
  press(field)
  expect(commits).toEqual([])
  press(canvas)
  expect(commits).toEqual(['A=48'])
  // nothing waits any more: another press applies nothing
  press(canvas)
  expect(commits).toEqual(['A=48'])
})

it('a popover that closes on the press applies the value first', () => {
  const { target, field, onCommit } = render()
  // the popover listens before the typing starts, and its close removes the field
  const off = onPressOutside(
    () => target,
    () => target.remove(),
  )
  field.focus()
  type(field, '250')
  press(document.body)
  off()
  expect(onCommit.mock.calls).toEqual([[250]])
})

it('Escape drops the typed value before it closes a popover around the field', () => {
  const { target, field, onCommit } = render()
  const close = vi.fn()
  const off = onPressOutside(() => target, close, { escape: true })
  field.focus()
  type(field, '250')
  key(field, 'Escape')
  expect(field.value).toBe('12')
  expect(close).not.toHaveBeenCalled()
  key(field, 'Escape')
  expect(close).toHaveBeenCalledTimes(1)
  off()
  expect(onCommit).not.toHaveBeenCalled()
})

it('a value typed for one target is dropped when another takes its place without a press', () => {
  const { field, props, onCommit } = render({ target: 'A' })
  field.focus()
  type(field, '48')
  props.target = 'B'
  flushSync()
  field.blur()
  flushSync()
  expect(onCommit).not.toHaveBeenCalled()
  expect(field.value).toBe('12')
})

it('a live field goes back to its value from before the typing', () => {
  const live = (given: Record<string, unknown> = {}) => {
    const field = render({
      ...given,
      oninput: (n: number) => (field.props.value = n),
      onCommit: (n: number | null) => (field.props.value = n),
    })
    return field
  }
  // emptied from the end, as Backspace does: 1 is followed live, and is no value to keep
  const emptied = live()
  type(emptied.field, '1')
  type(emptied.field, '')
  emptied.field.dispatchEvent(new FocusEvent('blur'))
  flushSync()
  expect([emptied.props.value, emptied.field.value]).toEqual([12, '12'])
  const escaped = live()
  type(escaped.field, '48')
  expect(escaped.props.value).toBe(48)
  key(escaped.field, 'Escape')
  expect([escaped.props.value, escaped.field.value]).toEqual([12, '12'])
  // an arrow from an emptied field steps the value from before
  const stepped = live()
  type(stepped.field, '1')
  type(stepped.field, '')
  key(stepped.field, 'ArrowUp')
  expect(stepped.props.value).toBe(13)
  // where empty is a value, emptying keeps it and Escape goes back to it
  const optional = live({ value: null, allowEmpty: true })
  type(optional.field, '5')
  key(optional.field, 'Escape')
  expect(optional.props.value).toBeNull()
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
