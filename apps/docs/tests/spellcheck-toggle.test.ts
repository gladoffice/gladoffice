// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: moved core imports and direct Svelte Ribbon regression coverage.
// Review → Spelling toggles the native check-as-you-type spellchecker (r168):
// the ribbon button flips the persisted pref, and the editorProps route (App's
// setOptions call) must actually move the spellcheck attribute on the editable
// DOM — a direct DOM write would be reverted by ProseMirror's attribute deco.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { SPELLCHECK_KEY, spellcheckEnabled } from '../src/renderer/spellcheck-pref'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import {
  mountNativeRibbon,
  stubRibbonResizeObserver,
  type NativeRibbon,
} from './helpers/native-ribbon'

function makeEditor(): Editor {
  return new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'hello world' }] }],
    },
  })
}

describe('spellcheck preference', () => {
  afterEach(() => localStorage.removeItem(SPELLCHECK_KEY))

  it('defaults to enabled and follows the stored flag', () => {
    expect(spellcheckEnabled()).toBe(true)
    localStorage.setItem(SPELLCHECK_KEY, '0')
    expect(spellcheckEnabled()).toBe(false)
    localStorage.setItem(SPELLCHECK_KEY, '1')
    expect(spellcheckEnabled()).toBe(true)
  })
})

describe('editorProps route', () => {
  it('moves the spellcheck attribute on the editable DOM via setOptions', () => {
    const editor = new Editor({
      element: document.createElement('div'),
      extensions: editorExtensions,
      editorProps: { attributes: { class: 'doc-page', spellcheck: 'true' } },
      content: { type: 'doc', content: [{ type: 'docParagraph' }] },
    })
    expect(editor.view.dom.getAttribute('spellcheck')).toBe('true')
    editor.setOptions({
      editorProps: {
        ...editor.options.editorProps,
        attributes: {
          ...(editor.options.editorProps.attributes as Record<string, string>),
          spellcheck: 'false',
        },
      },
    })
    expect(editor.view.dom.getAttribute('spellcheck')).toBe('false')
    editor.destroy()
  })
})

describe('Review → Spelling toggle', () => {
  let editor: Editor
  let ribbon: NativeRibbon | undefined
  let container: HTMLElement
  const onSpellcheck = vi.fn()

  function renderRibbon(spellcheck: boolean) {
    if (ribbon) ribbon.render({ spellcheck, onSpellcheck })
    else ribbon = mountNativeRibbon(editor, 'en', { spellcheck, onSpellcheck })
    container = ribbon.container
  }

  const spellingButton = () =>
    [...container.querySelectorAll<HTMLButtonElement>('.rb-big')].find(
      // the icon's SVG text glyph ("abc") is part of textContent, so match the label span
      (b) =>
        b.querySelector('span:last-child')?.textContent === translate('en', 'ribbonSpellcheckBtn'),
    )

  beforeEach(() => {
    stubRibbonResizeObserver()
    editor = makeEditor()
  })

  afterEach(() => {
    ribbon?.dispose()
    ribbon = undefined
    vi.unstubAllGlobals()
    editor.destroy()
    onSpellcheck.mockClear()
  })

  it('shows an active toggle that reports the flipped state on click', () => {
    renderRibbon(true)
    const reviewTab = [...container.querySelectorAll<HTMLButtonElement>('.ribbon-tab')].find(
      (b) => b.textContent === translate('en', 'ribbonTabReview'),
    )!
    flushSync(() => reviewTab.click())
    const btn = spellingButton()!
    expect(btn.className).toContain('active')
    flushSync(() => btn.click())
    expect(onSpellcheck).toHaveBeenCalledWith(false)
  })

  it('renders inactive when spellcheck is off and re-enables on click', () => {
    renderRibbon(false)
    const reviewTab = [...container.querySelectorAll<HTMLButtonElement>('.ribbon-tab')].find(
      (b) => b.textContent === translate('en', 'ribbonTabReview'),
    )!
    flushSync(() => reviewTab.click())
    const btn = spellingButton()!
    expect(btn.className).not.toContain('active')
    flushSync(() => btn.click())
    expect(onSpellcheck).toHaveBeenCalledWith(true)
  })
})
