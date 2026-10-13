// SPDX-License-Identifier: Apache-2.0
import { flushSync } from 'svelte'
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { editorExtensions, textboxSubExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import DesignTab from '../src/web-svelte/Design.svelte'
import LayoutTab from '../src/web-svelte/Layout.svelte'
import { renderNative } from './helpers/native-component'
import type { SectionSettings } from '@gladoffice/docx-engine'

vi.mock('react', () => {
  throw new Error('Native Design and Layout must not import React')
})
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  document.body.replaceChildren()
})
const section: SectionSettings = {
  pageWidth: 12240,
  pageHeight: 15840,
  orientation: 'portrait',
  marginTop: 1440,
  marginRight: 1440,
  marginBottom: 1440,
  marginLeft: 1440,
  pageBorder: false,
  columns: 1,
}
function makeEditor(textbox = false) {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: textbox ? textboxSubExtensions : editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Target' }] }],
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.setTextSelection(2)
  return editor
}
function setup(kind: 'design' | 'layout') {
  const editor = makeEditor()
  const onSection = vi.fn()
  const onThemeFonts = vi.fn()
  const view =
    kind === 'design'
      ? renderNative(DesignTab, {
          editor,
          hasDoc: true,
          lang: 'en',
          dropdown: 'theme',
          setDropdown: vi.fn(),
          pageColor: null,
          onPageColor: vi.fn(),
          section,
          onSection,
          watermark: null,
          onWatermark: vi.fn(),
          themeFonts: null,
          onThemeFonts,
          onThemeColors: vi.fn(),
          onTheme: vi.fn(),
        })
      : renderNative(LayoutTab, {
          editor,
          hasDoc: true,
          lang: 'en',
          dropdown: 'columns',
          setDropdown: vi.fn(),
          section,
          onSection,
          activeSection: null,
          onInsertSectionBreak: vi.fn(),
          onPaperSizeAll: vi.fn(),
          mirrorMargins: false,
          onMirrorMargins: vi.fn(),
        })
  const render = (hasDoc: boolean) => view.update({ hasDoc })
  disposers.push(view.unmount)
  return { editor, container: view.container, onSection, onThemeFonts, render }
}
it('Design rejects an open theme menu after editing is disabled', () => {
  const view = setup('design')
  view.render(false)
  flushSync(() => view.container.querySelector<HTMLButtonElement>('.layout-menu button')?.click())
  expect(view.onThemeFonts).not.toHaveBeenCalled()
})
it('Layout rejects an open columns menu after editing is disabled', () => {
  const view = setup('layout')
  view.render(false)
  flushSync(() => view.container.querySelector<HTMLButtonElement>('.layout-menu button')?.click())
  expect(view.onSection).not.toHaveBeenCalled()
})
it('Layout paragraph fields target the active textbox on blur', () => {
  const sub = makeEditor(true)
  setActiveSubEditor(sub)
  const view = setup('layout')
  const field = view.container.querySelector<HTMLInputElement>('input[aria-label="Indent Left"]')!
  flushSync(() => {
    field.focus()
    field.value = '1 in'
    field.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  })
  expect(sub.getAttributes('docParagraph').indentLeft).toBe(1440)
  expect(view.editor.getAttributes('docParagraph').indentLeft).toBeNull()
})
