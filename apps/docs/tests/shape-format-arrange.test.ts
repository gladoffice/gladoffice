// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice: browser adaptation, branding, and direct Svelte Ribbon regression coverage.
/**
 * The Shape Format tab's Arrange group: wrap text plus the stacking commands,
 * where Word puts them. The commands themselves are unit-tested in
 * floating-z-order.test.ts; this mounts the real ribbon and checks the group
 * is wired to the selected shape.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { NodeSelection } from '@tiptap/pm/state'
import { parseDocx } from '@gladoffice/docx-engine'
import { buildDocx } from '../../../packages/docx-engine/tests/helpers/build-docx'
import { insertShapeAt } from '../src/renderer/insert-actions'
import { blocksToPmDoc } from '@gladoffice/docs-core/editor/convert'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import {
  mountNativeRibbon,
  stubRibbonResizeObserver,
  type NativeRibbon,
} from './helpers/native-ribbon'

const ribbons: NativeRibbon[] = []
const editors: Editor[] = []
beforeEach(stubRibbonResizeObserver)
afterEach(() => {
  for (const ribbon of ribbons.splice(0)) ribbon.dispose()
  for (const editor of editors.splice(0)) if (!editor.isDestroyed) editor.destroy()
  vi.unstubAllGlobals()
})

async function openBlankDoc() {
  const source = await buildDocx({ bodyXml: '<w:p><w:r><w:t>Body text</w:t></w:r></w:p>' })
  const parsed = await parseDocx(source)
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: blocksToPmDoc(parsed.blocks) as never,
  })
  editors.push(editor)
  return { editor }
}

/** insert a rect shape and select it as a single click would */
function selectShape(editor: Editor): number {
  insertShapeAt(editor, 'rect')
  let pos = -1
  editor.state.doc.descendants((node, at) => {
    if (node.type.name === 'docProtected' && node.attrs.textboxes) pos = at
    return true
  })
  editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)))
  return pos
}

function mountRibbon(editor: Editor) {
  const ribbon = mountNativeRibbon(editor, 'en')
  ribbons.push(ribbon)
  return ribbon
}

/** controls are addressed by their tooltip so the test does not pin a locale */
const tipped = (container: HTMLElement, key: StringKey): HTMLButtonElement =>
  container.querySelector(
    `.ribbon-body [data-tip="${translate('en', key)}"], .ribbon-body [aria-label="${translate('en', key)}"]`,
  ) as HTMLButtonElement

/** Drive a shared Dropdown (gs-dd): open the trigger, click the option by value. */
function pickDropdown(container: HTMLElement, dd: HTMLButtonElement, value: string): void {
  flushSync(() => dd.click())
  const item = container.querySelector<HTMLButtonElement>(`.gs-dd-item[data-value="${value}"]`)!
  flushSync(() => item.click())
}

const attrsOf = (editor: Editor, pos: number) => editor.state.doc.nodeAt(pos)!.attrs

const wrapperClass = (editor: Editor, pos: number): string =>
  (editor.view.nodeDOM(pos) as HTMLElement).className

describe('the Shape Format Arrange group', () => {
  it('is only on screen while a shape is selected', async () => {
    const { editor } = await openBlankDoc()
    const { container, dispose, render } = mountRibbon(editor)
    expect(tipped(container, 'appBringToFront')).toBeNull()

    selectShape(editor)
    // the ribbon switches to Shape Format itself once the shape is selected
    render()
    expect(tipped(container, 'appBringToFront')).not.toBeNull()

    dispose()
    editor.destroy()
  })

  it('applies wrap text to the selected shape', async () => {
    const { editor } = await openBlankDoc()
    const pos = selectShape(editor)
    const { container, dispose } = mountRibbon(editor)

    pickDropdown(container, tipped(container, 'ribbonWrapText'), 'behind')
    expect(attrsOf(editor, pos).imageWrap).toBe('behind')
    expect(wrapperClass(editor, pos)).toContain('doc-protected-floating')
    expect(wrapperClass(editor, pos)).toContain('doc-protected-behind')

    pickDropdown(container, tipped(container, 'ribbonWrapText'), 'square-left')
    expect(attrsOf(editor, pos).imageWrap).toBe('square-left')
    expect(wrapperClass(editor, pos)).toContain('doc-protected-wrapside')

    pickDropdown(container, tipped(container, 'ribbonWrapText'), '')
    expect(attrsOf(editor, pos).imageWrap).toBeNull()

    dispose()
    editor.destroy()
  })

  it('runs the stacking commands on the selected shape', async () => {
    const { editor } = await openBlankDoc()
    const pos = selectShape(editor)
    const { container, dispose } = mountRibbon(editor)

    flushSync(() => tipped(container, 'appBringToFront').click())
    // a fresh shape is inline; the first reorder floats it in front
    expect(attrsOf(editor, pos).imageWrap).toBe('front')
    expect(attrsOf(editor, pos).imageZOrder).toBe(1)
    expect(wrapperClass(editor, pos)).toContain('doc-protected-floating')

    flushSync(() => tipped(container, 'appBringForward').click())
    expect(attrsOf(editor, pos).imageZOrder).toBe(2)

    flushSync(() => tipped(container, 'appSendBackward').click())
    expect(attrsOf(editor, pos).imageZOrder).toBe(1)

    flushSync(() => tipped(container, 'appSendToBack').click())
    expect(attrsOf(editor, pos).imageZOrder).toBe(0)

    dispose()
    editor.destroy()
  })
})
