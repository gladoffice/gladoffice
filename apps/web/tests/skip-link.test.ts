// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// docs/spec/accessibility.md, Keyboard › Skip link
import { afterEach, describe, expect, it } from 'vitest'
import { skipToMain } from '../src/skip-link'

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
