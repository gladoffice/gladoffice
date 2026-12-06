// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
// docs/spec/shell.md, UI consistency: Dates are a shared field. A text field in the
// language's order and a month grid with a select's keys; the value is an ISO date.
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it, vi } from 'vitest'
import DateField from '../src/svelte/DateField.svelte'

const labels = { choose: 'Choose a date', previousMonth: 'Previous month', nextMonth: 'Next month' }
const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
  document.body.replaceChildren()
})

function setup(lang: string, value = '2026-12-05') {
  const target = document.body.appendChild(document.createElement('div'))
  const onchange = vi.fn()
  const app = mount(DateField, { target, props: { value, lang, label: 'Date', labels, onchange } })
  flushSync()
  cleanups.push(() => void unmount(app))
  const field = target.querySelector<HTMLInputElement>('input')!
  const button = target.querySelector<HTMLButtonElement>('button[aria-haspopup]')!
  const active = () => document.activeElement as HTMLElement
  const key = (name: string, init: KeyboardEventInit = {}) => {
    active().dispatchEvent(
      new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...init }),
    )
    flushSync()
  }
  return { target, field, button, onchange, active, key }
}

describe('DateField', () => {
  it("parses a typed date in the language's order", () => {
    const { field, onchange } = setup('de')
    expect(field.type).toBe('text')
    expect(field.value).toBe('05.12.2026')
    field.value = '24.1.2027'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(onchange).toHaveBeenLastCalledWith('2027-01-24')
    expect(field.value).toBe('24.01.2027')
    // a text that is not a date gives the last one back
    field.value = '31.02.2027'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    flushSync()
    expect(field.getAttribute('aria-invalid')).toBe('true')
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(field.value).toBe('24.01.2027')
    expect(onchange).toHaveBeenCalledTimes(1)
  })

  it('shows the American order and starts its week on Sunday', () => {
    const { field, button, target } = setup('en-US')
    expect(field.value).toBe('12/05/2026')
    button.click()
    flushSync()
    const headers = [...target.querySelectorAll('[role="grid"] th')].map((th) => th.textContent)
    expect(headers[0]).toBe('Sun')
    expect(target.querySelector('[role="dialog"]')?.getAttribute('aria-label')).toBe(labels.choose)
  })

  it('the month grid moves with the arrow and page keys', async () => {
    const { button, target, active, key, onchange, field } = setup('en-GB')
    button.click()
    flushSync()
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-12-05'))
    expect(active().getAttribute('role')).toBe('gridcell')
    expect(active().getAttribute('aria-selected')).toBe('true')
    key('ArrowRight')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-12-06'))
    key('ArrowDown')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-12-13'))
    key('ArrowUp')
    key('ArrowLeft')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-12-05'))
    // the week starts on Monday in Britain: Saturday 5 December's week is 30 Nov to 6 Dec
    key('Home')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-11-30'))
    key('End')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-12-06'))
    key('PageDown')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2027-01-06'))
    expect(target.querySelector('.date-field-title')?.textContent).toBe('January 2027')
    key('PageUp')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-12-06'))
    key('PageUp')
    await vi.waitFor(() => expect(active().dataset.date).toBe('2026-11-06'))
    key('Enter')
    expect(onchange).toHaveBeenLastCalledWith('2026-11-06')
    expect(field.value).toBe('06/11/2026')
    expect(target.querySelector('[role="grid"]')).toBeNull()
    expect(active()).toBe(button)
  })

  it('keeps a year before 100 in its own century in the field and the grid', async () => {
    const { field, button, active, key, onchange } = setup('en-US', '0099-12-05')
    expect(field.value).toBe('12/05/0099')
    button.click()
    flushSync()
    await vi.waitFor(() => expect(active().dataset.date).toBe('0099-12-05'))
    key('ArrowRight')
    await vi.waitFor(() => expect(active().dataset.date).toBe('0099-12-06'))
    key('Enter')
    expect(onchange).toHaveBeenLastCalledWith('0099-12-06')
    // the blur after typing commits the text as it reads
    field.value = '12/5/20265'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(onchange).toHaveBeenCalledTimes(1)
    expect(field.value).toBe('12/06/0099')
    // the same day typed another way is written back in the language's form
    field.value = '12/6/0099'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(field.value).toBe('12/06/0099')
    // digits only, as a phone's number keyboard types them
    field.value = '01022027'
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
    expect(onchange).toHaveBeenLastCalledWith('2027-01-02')
  })

  it('leaving the grid with Tab closes it, so a later Escape reaches the dialog', async () => {
    const { button, target, active } = setup('fr')
    const next = document.body.appendChild(document.createElement('input'))
    button.click()
    flushSync()
    await vi.waitFor(() => expect(active().getAttribute('role')).toBe('gridcell'))
    // the focused day redrawn with a new month loses the focus to nothing: the grid stays
    active().dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
    flushSync()
    expect(target.querySelector('[role="grid"]')).not.toBeNull()
    // Tab from the grid moves the focus to the next field
    next.focus()
    flushSync()
    expect(target.querySelector('[role="grid"]')).toBeNull()
    expect(document.activeElement).toBe(next)
  })

  it('a day past 9999 or before year 1 cannot be picked or reached', async () => {
    const { button, target, active, key, onchange } = setup('en-US', '9999-12-31')
    button.click()
    flushSync()
    await vi.waitFor(() => expect(active().dataset.date).toBe('9999-12-31'))
    const beyond = target.querySelector<HTMLElement>('[data-date="10000-01-01"]')
    expect(beyond?.getAttribute('aria-disabled')).toBe('true')
    beyond?.click()
    flushSync()
    expect(onchange).not.toHaveBeenCalled()
    key('ArrowRight')
    key('PageDown')
    expect(target.querySelector('[role="grid"]')).not.toBeNull()
    expect(active().dataset.date).toBe('9999-12-31')
  })

  it('moving back to the field or the calendar button closes the grid', async () => {
    const { button, field, target, active } = setup('fr')
    button.click()
    flushSync()
    await vi.waitFor(() => expect(active().getAttribute('role')).toBe('gridcell'))
    // Shift+Tab or a click back into the text field
    field.focus()
    flushSync()
    expect(target.querySelector('[role="grid"]')).toBeNull()
    // a press on the calendar button while the grid is open closes it, and it stays closed
    button.click()
    flushSync()
    await vi.waitFor(() => expect(active().getAttribute('role')).toBe('gridcell'))
    button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    button.focus()
    button.click()
    flushSync()
    expect(target.querySelector('[role="grid"]')).toBeNull()
  })

  it('Escape closes the grid without reaching the dialog around it', async () => {
    const { button, target, active, key } = setup('fr')
    const outer = vi.fn()
    document.body.addEventListener('keydown', outer)
    button.click()
    flushSync()
    await vi.waitFor(() => expect(active().getAttribute('role')).toBe('gridcell'))
    key('Escape')
    expect(target.querySelector('[role="grid"]')).toBeNull()
    expect(active()).toBe(button)
    expect(outer).not.toHaveBeenCalled()
    document.body.removeEventListener('keydown', outer)
  })
})
