// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// The shared font name / size box (@gladoffice/ui/svelte/EditableMenuSelect.svelte):
// Enter or clicking away commits the draft (Excel), Escape reverts it.
import { flushSync, mount, tick, unmount } from 'svelte'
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
  return { target, input, outside, commits, picks, type, press, focus, blurTo }
}

describe('EditableMenuSelect', () => {
  it('blur commits the typed text', () => {
    const box = setup()
    box.focus()
    box.type('Georgia')
    box.blurTo(box.outside)
    expect(box.commits).toEqual(['Georgia'])
  })

  it('Escape on the caret of a closed list drops the typed text', () => {
    const box = setup()
    box.focus()
    box.type('Georgia')
    const caret = box.target.querySelector<HTMLElement>('.menu-select-caret')!
    box.blurTo(caret)
    keydown(caret, { key: 'Escape' })
    flushSync()
    expect(box.input.value).toBe('Aptos')
    box.blurTo(box.outside)
    expect(box.commits).toEqual([])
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

  it('ignores Enter while an IME composes', () => {
    const box = setup()
    box.focus()
    box.type('宋', { inputType: 'insertCompositionText', isComposing: true })
    box.press('Enter', { isComposing: true })
    expect(box.commits).toEqual([])
    expect(document.activeElement).toBe(box.input)
  })

  it('arrow keys and typing leave the list closed', () => {
    const box = setup()
    box.focus()
    box.press('ArrowDown')
    box.type('ca')
    expect(box.input.value).toBe('ca')
    expect(box.target.querySelector('[role="listbox"]')).toBeNull()
  })

  it('an editable size box with a step steps its value with the arrows', () => {
    const box = setup({ value: '11', unit: 'pt', step: 1, inputmode: 'decimal' })
    box.focus()
    box.press('ArrowUp')
    box.press('ArrowDown')
    // a typed draft steps from what is typed, its unit converted
    box.type('16px')
    box.press('ArrowUp')
    box.press('ArrowUp', { isComposing: true })
    expect(box.commits).toEqual(['12', '10', '13'])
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

  it('a list closed without a pick applies what was typed, and Escape drops it', () => {
    const box = setup()
    const caret = box.target.querySelector<HTMLButtonElement>('.menu-select-caret')!
    const openAfter = (text: string) => {
      box.focus()
      box.type(text)
      // the press moves the focus to the caret, then its click opens the list
      box.blurTo(caret)
      click(caret)
      flushSync()
      expect(box.target.querySelector('[role="listbox"]')).not.toBeNull()
    }
    openAfter('Georgia')
    box.outside.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    flushSync()
    expect(box.target.querySelector('[role="listbox"]')).toBeNull()
    expect(box.commits).toEqual(['Georgia'])
    openAfter('Verdana')
    click(caret)
    flushSync()
    expect(box.commits).toEqual(['Georgia', 'Verdana'])
    openAfter('Courier')
    keydown(caret, { key: 'Escape' })
    flushSync()
    expect(box.target.querySelector('[role="listbox"]')).toBeNull()
    expect(box.input.value).toBe('Aptos')
    // left with the keyboard, past the caret
    box.focus()
    box.type('Tahoma')
    box.blurTo(caret)
    expect(box.commits).toHaveLength(2)
    box.blurTo(box.outside)
    expect(box.commits).toEqual(['Georgia', 'Verdana', 'Tahoma'])
  })

  it('the caret opens the list on the chosen row and the arrows move through it', async () => {
    const box = setup({ value: 'Arial' })
    const caret = box.target.querySelector<HTMLButtonElement>('.menu-select-caret')!
    const focused = () => document.activeElement?.textContent?.trim()
    const list = () => box.target.querySelector('[role="listbox"]')
    const key = (name: string) => {
      keydown(document.activeElement as HTMLElement, { key: name })
      flushSync()
    }
    const open = async (): Promise<void> => {
      caret.focus()
      key('ArrowDown')
      await tick()
    }
    await open()
    expect(focused()).toBe('Arial')
    key('ArrowDown')
    expect(focused()).toBe('Calibri')
    key('Home')
    expect(focused()).toBe('Aptos')
    // the rows are one Tab stop with the caret
    expect(box.target.querySelectorAll('[role="option"]:not([tabindex="-1"])')).toHaveLength(0)
    key('Escape')
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(caret)
    await open()
    click(document.activeElement as HTMLElement)
    flushSync()
    expect(box.picks).toEqual(['Arial'])
    expect(document.activeElement).toBe(caret)
    // Tab closes the list and leaves from the caret
    await open()
    key('Tab')
    expect(list()).toBeNull()
    expect(document.activeElement).toBe(caret)
  })
})

/** Focus moving from the input into the list (jsdom does not focus on click). */
function blurToOption(input: HTMLInputElement, option: HTMLButtonElement): void {
  input.dispatchEvent(new FocusEvent('blur', { relatedTarget: option }))
  input.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: option }))
  flushSync()
}
