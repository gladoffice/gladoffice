// SPDX-License-Identifier: Apache-2.0
// Modified by GladOffice.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { flushSync } from 'svelte'
import { Editor } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { mountNativeRibbon, type NativeRibbon } from './helpers/native-ribbon'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { resetDeviceFonts } from '@gladoffice/fonts/device'

const setNative = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!

function editorWith(runs: Array<Record<string, unknown>>) {
  const editor = new Editor({
    element: document.createElement('div'),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [
        {
          type: 'docParagraph',
          content: runs.map((attrs, i) => ({
            type: 'text',
            text: `run${i} `,
            marks: [{ type: 'docTextStyle', attrs }],
          })),
        },
      ],
    },
  })
  editor.commands.selectAll()
  return editor
}

describe('font size box on a mixed selection', () => {
  it('reports mixed sizes only when the runs disagree', () => {
    const same = editorWith([{ sizeHalfPoints: 24 }, { sizeHalfPoints: 24 }])
    expect(computeFormatState(same).fontSizeMixed).toBe(false)
    same.destroy()
    const mixed = editorWith([{ sizeHalfPoints: 24 }, { sizeHalfPoints: 28 }])
    const state = computeFormatState(mixed)
    expect(state.fontSizeMixed).toBe(true)
    expect(state.fontSizePt).toBe(12)
    mixed.commands.setTextSelection(2)
    expect(computeFormatState(mixed).fontSizeMixed).toBe(false)
    mixed.destroy()
  })
})

describe('ribbon font and size combos', () => {
  let editor: Editor
  let host: HTMLDivElement
  let ribbon: NativeRibbon
  const render = () => ribbon.render()
  const fontBox = () => host.querySelector<HTMLInputElement>('input.rb-font-family')!
  const sizeBox = () => host.querySelector<HTMLInputElement>('input.rb-font-size')!
  const type = (box: HTMLInputElement, text: string) =>
    flushSync(() => {
      setNative.call(box, text)
      box.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
    })
  const key = (box: HTMLInputElement, k: string) =>
    flushSync(() => {
      box.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true }))
    })
  const menu = () => host.querySelector('.rb-font-family-menu')
  const families = () =>
    [...menu()!.querySelectorAll<HTMLElement>('[role="option"][data-font-family]')].map(
      (row) => row.dataset.fontFamily!,
    )
  /** waits until the picker's probe lists the installed fonts */
  const probed = () =>
    vi.waitFor(() => expect(menu()!.querySelector('[data-group="device"]')).not.toBeNull())

  beforeEach(() => {
    resetDeviceFonts()
    // the machine's fonts, found by the shared picker's probe
    vi.stubGlobal(
      'FontFace',
      class {
        constructor(
          _family: string,
          private src: string,
        ) {}
        load() {
          return ['Georgia', 'Impact', 'Verdana'].some((n) => this.src === `local("${n}")`)
            ? Promise.resolve(this)
            : Promise.reject(new Error('not installed'))
        }
      },
    )
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null)
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
        unobserve() {}
      },
    )
    editor = editorWith([
      { fontAscii: 'Calibri', sizeHalfPoints: 24 },
      { fontAscii: 'Calibri', sizeHalfPoints: 28 },
    ])
    ribbon = mountNativeRibbon(editor, 'zh')
    host = ribbon.container
  })
  afterEach(() => {
    ribbon.dispose()
    editor.destroy()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('blanks the size box on mixed sizes and Enter on a typed value applies it', () => {
    expect(sizeBox().value).toBe('')
    flushSync(() => sizeBox().focus())
    type(sizeBox(), '14')
    key(sizeBox(), 'Enter')
    expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(28)
    render()
    // the test UI language is zh: the box shows the number (its unit drawn beside it); only
    // the list names the CJK sizes
    expect(sizeBox().value).toBe('14')
    flushSync(() => sizeBox().focus())
    type(sizeBox(), '\u5c0f\u56db')
    key(sizeBox(), 'Enter')
    expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(24)
  })

  it('a size typed in another unit converts to pt (docs/spec/shell.md, Units inside number fields)', async () => {
    flushSync(() => sizeBox().focus())
    type(sizeBox(), '20px')
    // the unit parser loads with the first key
    await vi.dynamicImportSettled()
    key(sizeBox(), 'Enter')
    expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(30)
    render()
    flushSync(() => sizeBox().focus())
    type(sizeBox(), '2em')
    key(sizeBox(), 'Enter')
    expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(30)
  })

  it('Esc and blur restore the previous value without applying', () => {
    flushSync(() => sizeBox().focus())
    type(sizeBox(), '30')
    expect(sizeBox().value).toBe('30')
    key(sizeBox(), 'Escape')
    expect(sizeBox().value).toBe('')
    flushSync(() => fontBox().focus())
    type(fontBox(), 'Georgia')
    flushSync(() => fontBox().blur())
    expect(fontBox().value).toBe('Calibri')
    expect(editor.getAttributes('docTextStyle').fontAscii).toBe('Calibri')
    expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(24)
  })

  it('type-ahead opens the list, highlights the first match and Enter commits it', async () => {
    flushSync(() => fontBox().focus())
    type(fontBox(), 'ge')
    expect(menu()).not.toBeNull()
    expect(fontBox().value).toBe('Georgia')
    expect(fontBox().selectionStart).toBe(2)
    expect(fontBox().selectionEnd).toBe('Georgia'.length)
    await probed()
    expect(menu()!.querySelector('.row.active')?.getAttribute('data-font-family')).toBe('Georgia')
    const next = families()[1]
    key(fontBox(), 'ArrowDown')
    expect(menu()!.querySelector('.row.active')?.getAttribute('data-font-family')).toBe(next)
    expect(fontBox().value).toBe(next)
    key(fontBox(), 'ArrowUp')
    expect(fontBox().value).toBe('Georgia')
    key(fontBox(), 'Escape')
    expect(menu()).toBeNull()
    expect(fontBox().value).toBe('Calibri')
    expect(editor.getAttributes('docTextStyle').fontAscii).toBe('Calibri')

    flushSync(() => fontBox().focus())
    type(fontBox(), 'ta')
    key(fontBox(), 'Enter')
    expect(editor.getAttributes('docTextStyle').fontAscii).toBe('Tahoma')
  })

  it('opens the shared picker on the device fonts and commits a list click', async () => {
    flushSync(() => host.querySelector<HTMLButtonElement>('.rb-combo-caret')!.click())
    await probed()
    const labels = [...menu()!.querySelectorAll('[data-font-group]')].map((el) =>
      el.textContent?.trim(),
    )
    expect(labels.slice(0, 2)).toEqual([
      translate('zh', 'fontPickerOnDevice'),
      translate('zh', 'fontPickerGladOffice'),
    ])
    const impact = menu()!.querySelector<HTMLElement>('[data-font-family="Impact"]')!
    flushSync(() => impact.click())
    expect(editor.getAttributes('docTextStyle').fontAscii).toBe('Impact')
    expect(menu()).toBeNull()
  })

  it('keeps an explicit caret size instead of overwriting it with a pending font step', () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    try {
      flushSync(() => editor.commands.setTextSelection(2))
      render()
      const grow = host.querySelector<HTMLButtonElement>(
        `[aria-label="${translate('zh', 'ribbonGrowFont')}"]`,
      )!
      flushSync(() => grow.click())
      flushSync(() => grow.click())
      type(sizeBox(), '20')
      key(sizeBox(), 'Enter')
      expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(40)
      flushSync(() => vi.advanceTimersByTime(300))
      expect(editor.getAttributes('docTextStyle').sizeHalfPoints).toBe(40)
    } finally {
      vi.useRealTimers()
    }
  })
})
