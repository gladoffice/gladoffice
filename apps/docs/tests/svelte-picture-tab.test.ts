// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { Editor } from '@tiptap/core'
import { flushSync, mount, unmount } from 'svelte'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { setActiveSubEditor } from '@gladoffice/docs-core/editor/active-editor'
import { imageSizeOf } from '@gladoffice/docs-core/editor/image-actions'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import { computeFormatState } from '../src/renderer/components/ribbon-format-state'
import { setMeasurementUnit } from '../src/renderer/units'
import { WRAP_OPTIONS } from '../src/renderer/wrap-options'
import { createPictureTabActions, type PictureTabProps } from '../src/renderer/picture-tab-actions'
import PictureTab from '../src/web-svelte/PictureTab.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

vi.mock('react', () => {
  throw new Error('Svelte Picture Format must not load React')
})
vi.mock('@gladoffice/docs-core/editor/image-actions', () => ({ imageSizeOf: vi.fn() }))
const cleanups: (() => void | Promise<void>)[] = []
afterEach(async () => {
  setActiveSubEditor(null)
  for (const cleanup of cleanups.splice(0).reverse()) await cleanup()
  vi.resetAllMocks()
  document.body.replaceChildren()
  setMeasurementUnit(null)
})
function makeEditor() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [0, 1]
        .map((index) => ({
          type: 'docProtected',
          attrs: {
            blockType: 'image',
            docxIndex: index,
            imageDataUrl: `data:image/png;base64,picture${index}`,
            imageWidthPx: 200,
            imageHeightPx: 100,
            imageRotDeg: null,
            imageFlipH: false,
            imageFlipV: false,
          },
        }))
        .concat([{ type: 'docParagraph' } as never]),
    },
  })
  editor.commands.setNodeSelection(0)
  cleanups.push(() => {
    if (!editor.isDestroyed) editor.destroy()
  })
  return editor
}
type TabProps = PictureTabProps & { lang: 'en' | (typeof LANGS)[number] }
function render(given: (props: TabProps) => TabProps = (props) => props) {
  setMeasurementUnit('in')
  const editor = makeEditor()
  const props = createComponentProps<TabProps>({
    mainEditor: editor,
    formatState: computeFormatState(editor),
    canEdit: true,
    documentKey: 'first',
    sectionContentWidthPx: 624,
    onOpenPictureDialog: vi.fn(),
    onReplacePicture: vi.fn(),
    lang: 'en',
  })
  const host = document.body.appendChild(document.createElement('div'))
  const refresh = () => {
    props.formatState = computeFormatState(props.mainEditor)
  }
  editor.on('transaction', refresh)
  const instance = flushSync(() => mount(PictureTab, { target: host, props: given(props) }))
  let mounted = true
  const dispose = async () => {
    if (mounted) {
      mounted = false
      editor.off('transaction', refresh)
      await unmount(instance)
    }
  }
  cleanups.push(dispose)
  return { host, props, editor, dispose }
}
function button(host: HTMLElement, name: string) {
  return [...host.querySelectorAll<HTMLButtonElement>('button')].find(
    (el) => el.getAttribute('aria-label') === name || el.textContent?.trim() === name,
  )!
}
function click(el: HTMLElement) {
  flushSync(() => el.click())
}
function key(el: HTMLElement, key: string) {
  flushSync(() =>
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
  )
}
function field(host: HTMLElement, label: string) {
  return host.querySelector<HTMLInputElement>(`input[aria-label="${label}"]`)!
}
function type(el: HTMLInputElement, text: string) {
  flushSync(() => {
    el.focus()
    el.value = text
    el.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
function attrs(editor: Editor, index = 0) {
  return editor.state.doc.child(index).attrs
}

it('Svelte Picture Format preserves every launcher and guards read-only commands', () => {
  const { host, props, editor } = render()
  for (const [label, kind] of [
    ['Crop', 'crop'],
    ['Remove Background', 'cutout'],
  ]) {
    click(button(host, label))
    expect(props.onOpenPictureDialog).toHaveBeenLastCalledWith(kind)
  }
  click(button(host, 'Replace Image'))
  expect(props.onReplacePicture).toHaveBeenCalledOnce()
  const before = editor.getJSON()
  flushSync(() => {
    props.canEdit = false
  })
  expect(
    [...host.querySelectorAll<HTMLInputElement | HTMLButtonElement>('input, button')].every(
      (el) => el.disabled,
    ),
  ).toBe(true)
  for (const el of host.querySelectorAll<HTMLButtonElement>('button')) click(el)
  expect(editor.getJSON()).toEqual(before)
  expect(props.onOpenPictureDialog).toHaveBeenCalledTimes(2)
  expect(props.onReplacePicture).toHaveBeenCalledOnce()
})
it('Svelte Picture Format rotates and flips the selected picture with isolated undo', () => {
  const { host, editor } = render()
  const original = editor.getJSON()
  click(button(host, 'Rotate Left 90°'))
  expect(attrs(editor).imageRotDeg).toBe(270)
  click(button(host, 'Rotate Right 90°'))
  expect(attrs(editor).imageRotDeg).toBe(null)
  click(button(host, 'Flip Horizontal'))
  expect(attrs(editor).imageFlipH).toBe(true)
  expect(button(host, 'Flip Horizontal').getAttribute('aria-pressed')).toBe('true')
  click(button(host, 'Flip Vertical'))
  expect(attrs(editor).imageFlipV).toBe(true)
  expect(attrs(editor, 1).imageFlipH).toBe(false)
  expect(attrs(editor).imageDataUrl).toBe('data:image/png;base64,picture0')
  for (let i = 0; i < 4; i++) expect(editor.commands.undo()).toBe(true)
  expect(editor.getJSON()).toEqual(original)
  for (let i = 0; i < 4; i++) expect(editor.commands.redo()).toBe(true)
  expect(attrs(editor)).toMatchObject({ imageFlipH: true, imageFlipV: true })
})
it('Svelte Picture Format preserves all six wrap modes and three alignments', () => {
  const { host, editor } = render()
  const wrap = host.querySelector<HTMLElement>('[role="combobox"]')!
  for (const { value } of WRAP_OPTIONS) {
    click(wrap)
    expect(host.querySelectorAll('[role="option"]')).toHaveLength(6)
    click(host.querySelector(`[role="option"][data-value="${value ?? ''}"]`)!)
    expect(attrs(editor).imageWrap).toBe(value)
  }
  for (const [value, label] of [
    ['center', 'ribbonAlignCenterTip'],
    ['right', 'ribbonAlignRightTip'],
    [null, 'ribbonAlignLeftTip'],
  ] as const) {
    click(button(host, translate('en', label)))
    expect(attrs(editor).imageAlign).toBe(value)
    expect(button(host, translate('en', label)).getAttribute('aria-pressed')).toBe('true')
  }
  wrap.focus()
  key(wrap, 'ArrowDown')
  key(wrap, 'Escape')
  expect(host.querySelector('[role="listbox"]')).toBe(null)
  expect(document.activeElement).toBe(wrap)
})
it('Svelte Picture Format edits exact units with per-picture aspect lock', () => {
  const { host, props, editor } = render()
  type(field(host, 'Width'), '2 in')
  key(field(host, 'Width'), 'Enter')
  expect(attrs(editor)).toMatchObject({ imageWidthPx: 192, imageHeightPx: 96 })
  click(host.querySelector('input[type="checkbox"]')!)
  type(field(host, 'Width'), '3 in')
  key(field(host, 'Width'), 'Enter')
  expect(attrs(editor)).toMatchObject({ imageWidthPx: 288, imageHeightPx: 96 })
  type(field(host, 'Height'), '36 pt')
  key(field(host, 'Height'), 'Enter')
  expect(attrs(editor)).toMatchObject({ imageWidthPx: 288, imageHeightPx: 48 })
  flushSync(() => editor.commands.setNodeSelection(1))
  expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
  click(host.querySelector('input[type="checkbox"]')!)
  flushSync(() => {
    props.documentKey = 'second'
  })
  expect(host.querySelector<HTMLInputElement>('input[type="checkbox"]')!.checked).toBe(true)
})
it('Svelte Picture Format keeps the aspect lock off when only the ribbon commands are new', () => {
  // the ribbon spreads its commands, so every prop read through the spread follows them too
  const commands = createComponentProps({ current: {} })
  const { host, editor } = render(
    (props) =>
      new Proxy(props, {
        get(target, key, receiver) {
          void commands.current
          return Reflect.get(target, key, receiver)
        },
      }),
  )
  const lock = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
  click(lock)
  flushSync(() => {
    commands.current = {}
  })
  expect(lock.checked).toBe(false)
  type(field(host, 'Width'), '3 in')
  key(field(host, 'Width'), 'Enter')
  expect(attrs(editor)).toMatchObject({ imageWidthPx: 288, imageHeightPx: 100 })
})
it('Svelte Picture Format rejects stale size drafts and wrap choices', () => {
  const { host, editor } = render()
  const width = field(host, 'Width')
  type(width, '8 in')
  flushSync(() => editor.commands.updateAttributes('docProtected', { imageFlipH: true }))
  key(width, 'Enter')
  expect(attrs(editor).imageWidthPx).toBe(200)
  click(host.querySelector('[role="combobox"]')!)
  flushSync(() => editor.commands.updateAttributes('docProtected', { imageFlipV: true }))
  click(host.querySelector('[data-value="front"][role="option"]')!)
  expect(attrs(editor).imageWrap).toBe(null)
})
it('Svelte Picture Format resets native dimensions and preserves all other attributes', async () => {
  vi.mocked(imageSizeOf).mockResolvedValue({ width: 1200, height: 600 })
  const { host, props, editor } = render()
  flushSync(() => {
    props.sectionContentWidthPx = 500
  })
  click(button(host, 'Reset Size'))
  await vi.waitFor(() =>
    expect(attrs(editor)).toMatchObject({ imageWidthPx: 500, imageHeightPx: 250 }),
  )
  expect(attrs(editor)).toMatchObject({
    imageDataUrl: 'data:image/png;base64,picture0',
    docxIndex: 0,
  })
  expect(editor.commands.undo()).toBe(true)
  expect(attrs(editor)).toMatchObject({ imageWidthPx: 200, imageHeightPx: 100 })
})
it.each([
  'selection',
  'document',
  'permission',
  'editable',
  'destroy',
  'owner',
  'subeditor',
  'section',
  'dispose',
])(
  'Svelte Picture Format resets native dimensions and rejects stale decoding (%s)',
  async (reason) => {
    let resolve!: (dimensions: { width: number; height: number }) => void
    vi.mocked(imageSizeOf).mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r
        }),
    )
    const { host, props, editor, dispose } = render()
    click(button(host, 'Reset Size'))
    if (reason === 'selection') flushSync(() => editor.commands.setNodeSelection(1))
    if (reason === 'document')
      flushSync(() => {
        props.documentKey = 'changed'
      })
    if (reason === 'permission')
      flushSync(() => {
        props.canEdit = false
      })
    if (reason === 'editable') flushSync(() => editor.setEditable(false))
    if (reason === 'destroy') flushSync(() => editor.destroy())
    if (reason === 'owner')
      flushSync(() => {
        props.mainEditor = makeEditor()
        props.formatState = computeFormatState(props.mainEditor)
      })
    if (reason === 'subeditor') flushSync(() => setActiveSubEditor(makeEditor()))
    if (reason === 'section')
      flushSync(() => {
        props.sectionContentWidthPx = 300
      })
    if (reason === 'dispose') await dispose()
    resolve({ width: 400, height: 200 })
    await Promise.resolve()
    await Promise.resolve()
    if (!editor.isDestroyed)
      expect(attrs(editor)).toMatchObject({ imageWidthPx: 200, imageHeightPx: 100 })
  },
)
it('Svelte Picture Format translates all 21 languages without losing focused drafts', () => {
  const { host, props, editor } = render()
  const width = field(host, 'Width')
  type(width, '2.25 cm')
  const before = editor.getJSON()
  for (const lang of LANGS) {
    flushSync(() => {
      props.lang = lang
    })
    expect(button(host, translate(lang, 'ribbonCrop'))).toBeTruthy()
    expect(button(host, translate(lang, 'ribbonRotateLeft'))).toBeTruthy()
    expect(width.getAttribute('aria-label')).toBe(translate(lang, 'ribbonPicWidth'))
    expect(width.value).toBe('2.25 cm')
    expect(document.activeElement).toBe(width)
  }
  expect(editor.getJSON()).toEqual(before)
})
it('picture size actions clamp values and reject bad input or failed image decoding', async () => {
  const { props, editor } = render()
  const actions = createPictureTabActions(() => props)
  cleanups.push(() => actions.dispose())
  expect(actions.size('w', Number.NaN, true)).toBe(false)
  expect(actions.size('w', -1, true)).toBe(false)
  expect(actions.size('w', 999999, false)).toBe(true)
  expect(attrs(editor).imageWidthPx).toBe(2112)
  expect(actions.size('h', 1, false)).toBe(true)
  expect(attrs(editor).imageHeightPx).toBe(1)
  vi.mocked(imageSizeOf).mockRejectedValue(new Error('decode'))
  expect(await actions.reset()).toBe(false)
  expect(attrs(editor).imageWidthPx).toBe(2112)
})

it('Reset Size updates a focused dimension field and restores editor focus', async () => {
  vi.mocked(imageSizeOf).mockResolvedValue({ width: 120, height: 80 })
  const { host, editor } = render()
  const width = field(host, 'Width')
  type(width, '3 in')
  key(width, 'Enter')
  expect(document.activeElement).toBe(width)
  click(button(host, 'Reset Size'))
  await Promise.resolve()
  await Promise.resolve()
  flushSync()
  expect(attrs(editor)).toMatchObject({ imageWidthPx: 120, imageHeightPx: 80 })
  expect(width.value).toMatch(/^1\.25/)
  expect(document.activeElement).toBe(editor.view.dom)
})
