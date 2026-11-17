// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
import { flushSync } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import type { FormControlElement } from '../../types'
import { createDocument } from '../../utils/factory'
import { loadLazyParts } from '../lazy-parts'

// the dialogs and panels load when first shown; the app's idle preload fetches them early
beforeAll(() => loadLazyParts())

beforeAll(() => {
  Object.defineProperty(document, 'fonts', {
    configurable: true,
    value: Object.assign(new Set<FontFace>(), { ready: Promise.resolve() }),
  })
  globalThis.ResizeObserver = globalThis.IntersectionObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as never
  Element.prototype.scrollIntoView = () => {}
  Element.prototype.scrollTo = () => {}
  window.matchMedia = ((media: string) => ({
    matches: false,
    media,
    addEventListener() {},
    removeEventListener() {},
  })) as never
})

let dispose: (() => void) | undefined
afterEach(() => {
  dispose?.()
  dispose = undefined
  document.body.replaceChildren()
})

async function open(kind: 'site' | 'app') {
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: {
      settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    blank: { width: kind === 'site' ? 1280 : 390, height: 900, kind },
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  editor.loadDoc({ ...createDocument({ width: kind === 'site' ? 1280 : 390, height: 900 }), kind })
  flushSync()
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) =>
        b.title === name || b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
    )!
  if (!host.querySelector('[data-insert-form]')) button('Elements').click()
  flushSync()
  return { host, button }
}

for (const kind of ['site', 'app'] as const) {
  it(`${kind === 'site' ? 'website' : 'app'} Elements insert every form control with undo and redo`, async () => {
    const { host } = await open(kind)
    for (const control of [
      'text',
      'email',
      'number',
      'textarea',
      'checkbox',
      'radio',
      'select',
      'button',
    ]) {
      const insert = host.querySelector<HTMLButtonElement>(`[data-insert-form="${control}"]`)
      expect(insert, control).not.toBeNull()
      insert!.click()
      flushSync()
      const el = editor.page.elements.at(-1) as FormControlElement
      expect(el).toMatchObject({ type: 'form', control })
      expect(el.fontSize).toBe(16)
      expect(editor.selection).toEqual([el.id])
      const drawn = host.querySelector(`[data-el-id="${el.id}"] .artboard-form`)
      expect(drawn?.textContent).toContain(el.label)
      expect(drawn?.hasAttribute('inert')).toBe(true)
      editor.undo()
      expect(editor.page.elements.some((e) => e.id === el.id)).toBe(false)
      editor.redo()
      expect(editor.page.elements.some((e) => e.id === el.id)).toBe(true)
      flushSync()
    }
    dispose?.()
    dispose = undefined
    host.remove()
  })
}

it('the form toolbar edits labels, initial settings and styles on the canvas', async () => {
  const { host, button } = await open('site')
  const insert = (kind: string) => {
    const control = host.querySelector<HTMLButtonElement>(`[data-insert-form="${kind}"]`)
    expect(control).not.toBeNull()
    control!.click()
    flushSync()
    button('Form control').click()
    flushSync()
  }
  const field = (label: string, value: string) => {
    const input = [...host.querySelectorAll<HTMLLabelElement>('label')]
      .find((l) => l.textContent?.trim() === label)
      ?.querySelector<HTMLInputElement | HTMLTextAreaElement>('input,textarea')
    expect(input, label).toBeTruthy()
    input!.value = value
    input!.dispatchEvent(new Event('change', { bubbles: true }))
    flushSync()
  }
  insert('number')
  field('Label', 'Guests')
  // a number input's name is a formula's word (presentation.md, Interactive slides)
  field('Name', 'guests')
  field('Initial value', '3')
  field('Placeholder', 'How many?')
  field('Step', '0.5')
  expect(editor.selectedElements[0]).toMatchObject({
    label: 'Guests',
    fieldName: 'guests',
    value: '3',
    placeholder: 'How many?',
    step: 0.5,
  })
  button('Form control').click()
  flushSync()
  // Existing size and colour widgets write ordinary undoable document properties.
  const size = host.querySelector<HTMLInputElement>('input[aria-label="Font size"]')!
  size.value = '22'
  size.dispatchEvent(new Event('input', { bubbles: true }))
  size.dispatchEvent(new Event('blur', { bubbles: true }))
  flushSync()
  button('Fill color').click()
  flushSync()
  const hex = [...host.querySelectorAll<HTMLInputElement>('input')].find((i) =>
    i.value.startsWith('#'),
  )!
  hex.value = '#ffeecc'
  hex.dispatchEvent(new Event('input', { bubbles: true }))
  flushSync()
  const el = editor.selectedElements[0] as FormControlElement
  expect(el).toMatchObject({ fontSize: 22, fill: '#ffeecc' })
  const canvas = host.querySelector(`[data-el-id="${el.id}"] .artboard-form`)!
  expect(canvas.textContent).toContain('Guests')
  expect(canvas.querySelector('input')?.value).toBe('3')
  button('Fill color').click()
  flushSync()

  insert('select')
  field('Options (one per line)', 'Small\nLarge')
  field('Initial value', 'Large')
  expect(editor.selectedElements[0]).toMatchObject({ options: ['Small', 'Large'], value: 'Large' })
  button('Form control').click()
  flushSync()
  insert('radio')
  field('Field name', 'size')
  const checked = [...host.querySelectorAll<HTMLLabelElement>('label')]
    .find((l) => l.textContent?.trim() === 'Checked')!
    .querySelector<HTMLInputElement>('input')!
  checked.click()
  flushSync()
  expect(editor.selectedElements[0]).toMatchObject({ fieldName: 'size', checked: true })
  editor.undo()
  expect((editor.selectedElements[0] as FormControlElement).checked).toBe(false)
  button('Form control').click()
  flushSync()
  insert('textarea')
  const initial = [...host.querySelectorAll<HTMLLabelElement>('label')].find(
    (l) => l.textContent?.trim() === 'Initial value',
  )!
  expect(initial.querySelector('textarea')).not.toBeNull()
  field('Initial value', 'First line\nSecond line')
  const area = editor.selectedElements[0] as FormControlElement
  expect(area.value).toBe('First line\nSecond line')
  expect(host.querySelector<HTMLTextAreaElement>(`[data-el-id="${area.id}"] textarea`)?.value).toBe(
    'First line\nSecond line',
  )
})
