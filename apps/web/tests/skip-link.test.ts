// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/accessibility.md, Keyboard › Skip link
import { afterEach, describe, expect, it } from 'vitest'
import { focusTopBar, regionKeydown, skipToMain } from '../src/skip-link'

afterEach(() => document.body.replaceChildren())

describe('skipToMain', () => {
  it('focuses the File button of an editor mounted in the page', () => {
    document.body.innerHTML = `<main id="panels">
      <div class="editor-panel" hidden><button class="gladoffice-file-menu-trigger" id="other"></button></div>
      <div class="editor-panel"><div class="editor-page"><button class="gladoffice-file-menu-trigger" id="file"></button></div></div>
    </main>`
    expect(skipToMain()).toBe(true)
    expect(document.activeElement?.id).toBe('file')
  })

  it("focuses the File button inside the open editor's frame", () => {
    document.body.innerHTML = `<main id="panels"><div class="editor-panel"><iframe data-editor-kind="docs"></iframe></div></main>`
    const frame = document.querySelector('iframe')!
    const button = frame.contentDocument!.createElement('button')
    button.className = 'gladoffice-file-menu-trigger'
    frame.contentDocument!.body.append(button)
    expect(skipToMain()).toBe(true)
    expect(frame.contentDocument!.activeElement).toBe(button)
  })

  it("on Home focuses Home's content", () => {
    document.body.innerHTML = `<main id="panels"><section><button>Open</button></section></main>`
    expect(skipToMain()).toBe(true)
    expect(document.activeElement?.id).toBe('panels')
    expect(document.getElementById('panels')!.tabIndex).toBe(-1)
  })
})

describe('F6 between the top bar and the open editor', () => {
  const page = () => {
    document.body.innerHTML = `<header class="shell-bar"><a class="brand" href="#">Home</a>
      <button class="tab" aria-selected="false">One</button><button class="tab" id="open" aria-selected="true">Two</button></header>
      <main id="panels"><div class="editor-panel"><div class="editor-page"><button class="gladoffice-file-menu-trigger" id="file"></button><textarea id="text"></textarea></div></div></main>`
  }
  const f6 = (init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key: 'F6', cancelable: true, ...init })
    regionKeydown(event)
    return event
  }

  it('F6 in the editor goes to the open tab, F6 in the top bar goes to the editor', () => {
    page()
    document.getElementById('text')!.focus()
    expect(f6().defaultPrevented).toBe(true)
    expect(document.activeElement?.id).toBe('open')
    f6({ shiftKey: true })
    expect(document.activeElement?.id).toBe('file')
    f6({ ctrlKey: true })
    expect(document.activeElement?.id).toBe('open')
  })

  it('Shift+F6 in the editor goes to its status bar first, and from there to the open tab or with F6 back', () => {
    page()
    document
      .querySelector('.editor-page')!
      .insertAdjacentHTML('beforeend', '<div data-status-bar><button id="zoom"></button></div>')
    document.getElementById('text')!.focus()
    f6({ shiftKey: true })
    expect(document.activeElement?.id).toBe('zoom')
    f6()
    expect(document.activeElement?.id).toBe('text')
    f6({ shiftKey: true })
    f6({ shiftKey: true })
    expect(document.activeElement?.id).toBe('open')
    document.getElementById('text')!.focus()
    f6()
    expect(document.activeElement?.id).toBe('open')
  })

  it('leaves Alt+F6 and other keys alone; with no tab the logo takes the focus', () => {
    page()
    document.getElementById('text')!.focus()
    expect(f6({ altKey: true }).defaultPrevented).toBe(false)
    expect(document.activeElement?.id).toBe('text')
    document.querySelectorAll('.tab').forEach((tab) => tab.remove())
    expect(focusTopBar()).toBe(true)
    expect(document.activeElement?.className).toBe('brand')
  })

  it('on Home with no editor open F6 is left to the browser', () => {
    document.body.innerHTML = `<header class="shell-bar"><a class="brand" href="#">Home</a></header>
      <main id="panels"><section><button id="card">Open</button></section></main>`
    document.getElementById('card')!.focus()
    expect(f6().defaultPrevented).toBe(false)
    expect(f6().defaultPrevented).toBe(false)
    expect(document.activeElement?.id).toBe('card')
  })
})
