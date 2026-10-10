// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shared font name / size box (@gladoffice/ui/svelte/EditableMenuSelect.svelte):
// Sheets commits on blur (Excel), Docs commits on Enter only (Word).
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, describe, expect, it } from 'vitest'
import EditableMenuSelect from '@gladoffice/ui/svelte/EditableMenuSelect.svelte'
import { click, keydown } from './chrome-harness'

const OPTIONS = [
  { value: 'Aptos', label: 'Aptos' },
  { value: 'Arial', label: 'Arial' },
  { value: 'Calibri', label: 'Calibri' },
]

let cleanup: (() => void) | undefined
afterEach(() => {
  cleanup?.()
  cleanup = undefined
})

function setup(props: Record<string, unknown> = {}) {
  const commits: string[] = []
  const picks: string[] = []
  const events: string[] = []
  const target = document.body.appendChild(document.createElement('div'))
  const outside = document.body.appendChild(document.createElement('button'))
  const app = mount(EditableMenuSelect, {
    target,
    props: {
      label: 'Font',
      value: 'Aptos',
      options: OPTIONS,
      onPick: (value: string) => picks.push(value),
      commit: (text: string) => commits.push(text),
      onFocus: () => events.push('focus'),
      onBlur: () => events.push('blur'),
      onDone: () => events.push('done'),
      ...props,
    },
  })
  flushSync()
  cleanup = () => {
    void unmount(app)
    target.remove()
    outside.remove()
  }
  const input = target.querySelector('input')!
  const type = (text: string, init: InputEventInit = { inputType: 'insertText' }): void => {
    input.value = text
    input.setSelectionRange(text.length, text.length)
    input.dispatchEvent(new InputEvent('input', { bubbles: true, ...init }))
    flushSync()
  }
  const press = (key: string, init: KeyboardEventInit = {}): void => {
    keydown(input, { key, ...init })
    flushSync()
  }
  const focus = (): void => {
    input.focus()
    flushSync()
  }
  const blurTo = (element: HTMLElement): void => {
    element.focus()
    flushSync()
  }
  return { target, input, outside, commits, picks, events, type, press, focus, blurTo }
}

describe('EditableMenuSelect, commit on Enter (Docs)', () => {
  it('Enter commits the typed text', () => {
    const box = setup({ commitOn: 'enter' })
    box.focus()
    box.type('Georgia')
    box.press('Enter')
    expect(box.commits).toEqual(['Georgia'])
    expect(document.activeElement).not.toBe(box.input)
    expect(box.events).toEqual(['focus', 'blur', 'done'])
  })

  it('Escape cancels the draft', () => {
    const box = setup({ commitOn: 'enter' })
    box.focus()
    box.type('Georgia')
    box.press('Escape')
    expect(box.commits).toEqual([])
    expect(box.input.value).toBe('Aptos')
    expect(box.events).toContain('done')
  })

  it('blur cancels the draft', () => {
    const box = setup({ commitOn: 'enter' })
    box.focus()
    box.type('Georgia')
    box.blurTo(box.outside)
    expect(box.commits).toEqual([])
    expect(box.input.value).toBe('Aptos')
    expect(box.events).toEqual(['focus', 'blur'])
  })

  it('ignores Enter while an IME composes', () => {
    const box = setup({ commitOn: 'enter' })
    box.focus()
    box.type('宋', { inputType: 'insertCompositionText', isComposing: true })
    box.press('Enter', { isComposing: true })
    expect(box.commits).toEqual([])
    expect(document.activeElement).toBe(box.input)
  })

  it('arrow keys open the list, step through it and Enter picks the entry', () => {
    let opened = 0
    const box = setup({ commitOn: 'enter', arrowKeys: true, onOpen: () => opened++ })
    box.focus()
    box.press('ArrowDown')
    expect(opened).toBe(1)
    expect(box.input.value).toBe('Arial')
    expect(box.target.querySelector('[role="option"].active')?.textContent?.trim()).toBe('Arial')
    box.press('ArrowDown')
    box.press('ArrowUp')
    expect(box.input.value).toBe('Arial')
    box.press('Enter')
    expect(box.picks).toEqual(['Arial'])
    expect(box.commits).toEqual([])
    expect(box.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('autocomplete fills in the first matching entry and selects the completed tail', () => {
    const box = setup({ commitOn: 'enter', autocomplete: true })
    box.focus()
    box.type('ca')
    expect(box.input.value).toBe('Calibri')
    expect([box.input.selectionStart, box.input.selectionEnd]).toEqual([2, 7])
    expect(box.target.querySelector('[role="listbox"]')).not.toBeNull()
    box.press('Enter')
    expect(box.picks).toEqual(['Calibri'])
  })

  it('does not complete while deleting', () => {
    const box = setup({ commitOn: 'enter', autocomplete: true })
    box.focus()
    box.type('ca', { inputType: 'deleteContentBackward' })
    expect(box.input.value).toBe('ca')
  })
})

describe('EditableMenuSelect, commit on blur (Sheets default)', () => {
  it('blur commits the typed text', () => {
    const box = setup()
    box.focus()
    box.type('Georgia')
    box.blurTo(box.outside)
    expect(box.commits).toEqual(['Georgia'])
  })

  it('Enter commits and Escape reverts', () => {
    const box = setup()
    box.focus()
    box.type('Georgia')
    box.press('Enter')
    box.focus()
    box.type('Verdana')
    box.press('Escape')
    expect(box.commits).toEqual(['Georgia'])
  })

  it('arrow keys and typing leave the list closed unless enabled', () => {
    const box = setup()
    box.focus()
    box.press('ArrowDown')
    box.type('ca')
    expect(box.input.value).toBe('ca')
    expect(box.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('a click on a list entry picks it without committing the draft', () => {
    const box = setup()
    box.focus()
    box.type('Georgia')
    click(box.target.querySelector('.menu-select-caret')!)
    const option = [...box.target.querySelectorAll<HTMLButtonElement>('[role="option"]')].find(
      (button) => button.textContent?.trim() === 'Calibri',
    )!
    blurToOption(box.input, option)
    click(option)
    expect(box.picks).toEqual(['Calibri'])
    expect(box.commits).toEqual([])
  })
})

/** Focus moving from the input into the list (jsdom does not focus on click). */
function blurToOption(input: HTMLInputElement, option: HTMLButtonElement): void {
  input.dispatchEvent(new FocusEvent('blur', { relatedTarget: option }))
  input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: option }))
  flushSync()
}
