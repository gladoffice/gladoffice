// SPDX-License-Identifier: Apache-2.0
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, tick, unmount, type ComponentProps } from 'svelte'
import { Editor } from '@tiptap/core'
import { LANGS } from '@gladoffice/i18n'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate } from '@gladoffice/docs-core/i18n/locale'
import type { ClipboardPayload } from '@gladoffice/docs-core/editor/paste-actions'
import PasteSpecial from '../src/web-svelte/PasteSpecial.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'
import { mockClipboard } from './helpers/clipboard'

vi.mock('react', () => {
  throw new Error('Svelte Paste Special must not load React')
})
const insertImage = vi.hoisted(() => vi.fn(async () => true))
vi.mock('@gladoffice/docs-core/editor/image-actions', () => ({
  insertImageFromDataUrl: insertImage,
}))
const disposers: (() => void | Promise<void>)[] = []
afterEach(async () => {
  for (const dispose of disposers.splice(0).reverse()) await dispose()
  vi.unstubAllGlobals()
  insertImage.mockClear()
  document.body.replaceChildren()
})
const empty: ClipboardPayload = { html: '', text: '', image: null }
const rich: ClipboardPayload = {
  ...empty,
  html: '<p><strong>Rich clipboard</strong></p>',
  text: 'Rich clipboard',
}

function setup(read: () => Promise<ClipboardPayload> = async () => rich) {
  mockClipboard(read)
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    content: {
      type: 'doc',
      content: [{ type: 'docParagraph', content: [{ type: 'text', text: 'Original' }] }],
    },
  })
  disposers.push(() => editor.destroy())
  editor.commands.selectAll()
  const opener = document.body.appendChild(document.createElement('button'))
  opener.focus()
  const target = document.body.appendChild(document.createElement('div'))
  const onClose = vi.fn()
  const props = createComponentProps<ComponentProps<typeof PasteSpecial>>({
    editor,
    lang: 'en',
    onClose,
  })
  const component = mount(PasteSpecial, { target, props })
  let mounted = true
  const dispose = async () => {
    if (!mounted) return
    mounted = false
    await unmount(component)
    target.remove()
  }
  disposers.push(dispose)
  flushSync()
  const radios = () => [...target.querySelectorAll<HTMLInputElement>('input[type="radio"]')]
  const radio = (value: string) => radios().find((input) => input.value === value)!
  const ok = () => target.querySelector<HTMLButtonElement>('.primary')!
  const ready = async () => vi.waitFor(() => expect(radios().length).toBeGreaterThan(0))
  return { editor, opener, target, onClose, props, dispose, radios, radio, ok, ready }
}

it.each([
  [rich, ['html', 'text']],
  [{ ...empty, html: '<p>HTML only</p>' }, ['html', 'text']],
  [{ ...empty, text: 'Unicode α字' }, ['text']],
  [{ ...empty, text: ' ', image: new Blob(['image'], { type: 'image/png' }) }, ['picture']],
])(
  'Docs Paste Special offers available formats and selects the first: %j',
  async (payload, values) => {
    const ui = setup(async () => payload as ClipboardPayload)
    await ui.ready()
    expect(ui.radios().map((input) => input.value)).toEqual(values)
    expect(ui.radios()[0]!.checked).toBe(true)
    expect(ui.ok().disabled).toBe(false)
    expect(ui.editor.getText()).toBe('Original')
  },
)

it.each(['html', 'text'])(
  'Docs Paste Special preserves formatting choices and undo: %s',
  async (flavor) => {
    const ui = setup()
    const before = ui.editor.getJSON()
    await ui.ready()
    ui.radio(flavor).click()
    await tick()
    ui.ok().click()
    await tick()
    expect(ui.editor.getText()).toBe('Rich clipboard')
    expect(ui.editor.getHTML().includes('<strong>')).toBe(flavor === 'html')
    expect(ui.onClose).toHaveBeenCalledOnce()
    expect(ui.editor.commands.undo()).toBe(true)
    expect(ui.editor.getJSON()).toEqual(before)
  },
)

it('Docs Paste Special double-click pastes the selected picture flavor', async () => {
  const image = new Blob(['bitmap'], { type: 'image/png' })
  const ui = setup(async () => ({ ...rich, image }))
  await ui.ready()
  ui.radio('picture').click()
  await tick()
  ui.radio('picture')
    .closest('label')!
    .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  await vi.waitFor(() => expect(insertImage).toHaveBeenCalledOnce())
  expect(insertImage).toHaveBeenCalledWith(
    ui.editor,
    'data:image/png;base64,Yml0bWFw',
    'Image (pasted)',
    expect.any(Function),
  )
  expect(ui.editor.getText()).toBe('Original')
  expect(ui.onClose).toHaveBeenCalledOnce()
})

it.each(['empty', 'denied'])(
  'Docs Paste Special disables confirmation for an %s clipboard',
  async (kind) => {
    const ui = setup(async () => {
      if (kind === 'denied') throw new DOMException('Denied', 'NotAllowedError')
      return empty
    })
    await vi.waitFor(() =>
      expect(ui.target.querySelector('textarea')?.getAttribute('placeholder')).toContain(
        'paste here',
      ),
    )
    expect(document.activeElement).toBe(ui.target.querySelector('textarea'))
    expect(ui.radios()).toHaveLength(0)
    expect(ui.ok().disabled).toBe(true)
    ui.ok().click()
    expect(ui.editor.getText()).toBe('Original')
    expect(ui.onClose).not.toHaveBeenCalled()
  },
)

it('Docs Paste Special ignores clipboard completion after disposal', async () => {
  let finish!: (payload: ClipboardPayload) => void
  const ui = setup(
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  expect(ui.ok().disabled).toBe(true)
  await ui.dispose()
  finish(rich)
  await tick()
  await tick()
  expect(ui.editor.getText()).toBe('Original')
  expect(ui.onClose).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(ui.opener)
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(ui.onClose).not.toHaveBeenCalled()
})

it('Docs Paste Special cancels read-only and destroyed editor pastes', async () => {
  const ui = setup()
  await ui.ready()
  ui.editor.setEditable(false)
  await tick()
  expect(ui.ok().disabled).toBe(true)
  ui.radio('html').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  expect(ui.editor.getText()).toBe('Original')
  expect(ui.onClose).not.toHaveBeenCalled()
  ui.editor.setEditable(true)
  await tick()
  expect(ui.ok().disabled).toBe(false)
  ui.editor.destroy()
  await tick()
  expect(ui.ok().disabled).toBe(true)
})

it('Docs dialogs trap focus, close on Escape and restore the opener', async () => {
  const ui = setup()
  await ui.ready()
  const dialog = ui.target.querySelector('[role="dialog"]')!
  expect(dialog.getAttribute('aria-modal')).toBe('true')
  ui.ok().focus()
  const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true })
  ui.ok().dispatchEvent(tab)
  expect(tab.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(ui.radios()[0])
  const back = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey: true,
    bubbles: true,
    cancelable: true,
  })
  ui.radios()[0]!.dispatchEvent(back)
  expect(document.activeElement).toBe(ui.ok())
  const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  ui.ok().dispatchEvent(escape)
  expect(escape.defaultPrevented).toBe(true)
  expect(ui.onClose).toHaveBeenCalledOnce()
  expect(ui.editor.getText()).toBe('Original')
  await ui.dispose()
  expect(document.activeElement).toBe(ui.opener)
})

it.each(['cancel', 'backdrop', 'outside-escape'])(
  'Docs Paste Special cancels without editing: %s',
  async (action) => {
    const ui = setup()
    await ui.ready()
    if (action === 'cancel')
      ui.target.querySelector<HTMLButtonElement>('button:not(.primary)')!.click()
    if (action === 'backdrop')
      ui.target
        .querySelector('.modal-backdrop')!
        .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    if (action === 'outside-escape') {
      ;(document.activeElement as HTMLElement).blur()
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    }
    expect(ui.onClose).toHaveBeenCalledOnce()
    expect(ui.editor.getText()).toBe('Original')
  },
)

it('Docs Svelte Paste Special keeps its selection and focus across languages', async () => {
  const ui = setup()
  await ui.ready()
  const text = ui.radio('text')
  text.click()
  text.focus()
  for (const lang of LANGS) {
    ui.props.lang = lang
    await tick()
    expect(ui.radio('text')).toBe(text)
    expect(text.checked).toBe(true)
    expect(document.activeElement).toBe(text)
    expect(ui.target.querySelector('[role="dialog"]')!.getAttribute('aria-label')).toBe(
      translate(lang, 'ribbonPasteSpecialTitle'),
    )
  }
  expect(ui.editor.getText()).toBe('Original')
})

it('Docs dialogs keep Tab inside when the dialog container has focus', async () => {
  const ui = setup()
  await ui.ready()
  const dialog = ui.target.querySelector<HTMLElement>('[role="dialog"]')!
  dialog.focus()
  const backward = new KeyboardEvent('keydown', {
    key: 'Tab',
    shiftKey: true,
    bubbles: true,
    cancelable: true,
  })
  dialog.dispatchEvent(backward)
  expect(backward.defaultPrevented).toBe(true)
  expect(document.activeElement).toBe(ui.ok())
})

it('Docs dialog disposal preserves focus explicitly moved to another control', async () => {
  const ui = setup()
  await ui.ready()
  const next = document.body.appendChild(document.createElement('button'))
  next.focus()
  await ui.dispose()
  expect(document.activeElement).toBe(next)
})
