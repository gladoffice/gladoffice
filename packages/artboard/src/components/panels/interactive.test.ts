// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Interactive slides in the editor (docs/spec/editors/presentation.md, Interactive slides).
// The deck's Elements panel has an Interactive group (`data-insert-interactive="number"` and
// `"result"`); Website & App add the result at the end of Form controls with the same
// `data-insert-interactive="result"`.
import { flushSync, tick } from 'svelte'
import { afterEach, beforeAll, expect, it, vi } from 'vitest'
import { mountEditor, type ArtboardEditorContext } from '../../mount'
import { editor } from '../../store/editorStore.svelte'
import type { DocKind, FormControlElement, TextElement } from '../../types'
import { createDocument } from '../../utils/factory'
import { loadCalc } from '../../calc/load'
import { loadLazyParts } from '../lazy-parts'
import { labelOf } from './elementLabel'

beforeAll(() => loadLazyParts(), 120_000)
beforeAll(() => loadCalc())
// Elements imports Insert 3D model lazily; loaded whole here, so Vite's module runner (which
// counts dynamic imports, such as the lazy parts that actions.ts reaches, as cycles) never
// hands a later test's panel the half-evaluated component ("root_1 is not a function")
beforeAll(() => import('../../model3d/InsertModel3d.svelte'))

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

const SIZES: Record<DocKind, [number, number]> = {
  deck: [1280, 720],
  site: [1280, 900],
  app: [390, 900],
  design: [1080, 1080],
  video: [1920, 1080],
} as Record<DocKind, [number, number]>

async function open(kind: DocKind) {
  const [width, height] = SIZES[kind]
  const host = document.body.appendChild(document.createElement('div'))
  const handle = await mountEditor(host, {
    platform: {
      settings: { get: async (_key: string, fallback: unknown) => fallback, set: async () => {} },
    },
    lang: 'en',
    onDirty: vi.fn(),
    onTitle: vi.fn(),
    request: vi.fn(),
    blank: { width, height, kind },
  } as unknown as ArtboardEditorContext)
  dispose = () => handle.dispose()
  editor.loadDoc({ ...createDocument({ width, height }), kind })
  flushSync()
  const button = (name: string) =>
    [...host.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) =>
        b.title === name || b.getAttribute('aria-label') === name || b.textContent?.trim() === name,
    )!
  if (!host.querySelector('[data-insert-equation]')) button('Elements').click()
  flushSync()
  expect(host.querySelector('[data-insert-equation]')).not.toBeNull()
  return { host, button }
}

const insertButton = (host: HTMLElement, what: 'number' | 'result') =>
  host.querySelector<HTMLButtonElement>(`[data-insert-interactive="${what}"]`)

/** clicks an insert button and waits for the element (a result waits for the evaluator) */
async function insert(host: HTMLElement, what: 'number' | 'result') {
  const count = editor.page.elements.length
  insertButton(host, what)!.click()
  await vi.waitFor(() => expect(editor.page.elements.length).toBe(count + 1))
  await tick()
  flushSync()
  return editor.page.elements.at(-1)!
}

/** the popover field under a label's text */
function field(host: HTMLElement, label: string) {
  const input = [...host.querySelectorAll<HTMLLabelElement>('label')]
    .find((l) => l.firstChild?.textContent?.trim() === label)
    ?.querySelector<HTMLInputElement>('input')
  expect(input, label).toBeTruthy()
  return input!
}
function type(host: HTMLElement, label: string, value: string) {
  const input = field(host, label)
  input.value = value
  input.dispatchEvent(new Event('change', { bubbles: true }))
  flushSync()
  return input
}

it('deck Elements has an Interactive group with Number input and Calculated result', async () => {
  const { host } = await open('deck')
  const group = host.querySelector('[data-insert-interactive-group]')
  expect(group?.textContent).toContain('Number input')
  expect(group?.textContent).toContain('Calculated result')
  // no form controls of Website & App in a deck
  expect(host.querySelector('[data-insert-form]')).toBeNull()

  const input = (await insert(host, 'number')) as FormControlElement
  expect(input).toMatchObject({ type: 'form', control: 'number', fieldName: 'input1', value: '0' })
  expect(input.fontSize).toBe(24)
  expect(input.height).toBeGreaterThanOrEqual(100)
  expect(editor.selection).toEqual([input.id])
  const second = (await insert(host, 'number')) as FormControlElement
  expect(second.fieldName).toBe('input2')

  editor.updateElements([input.id], { value: '1234.5' })
  const result = (await insert(host, 'result')) as TextElement
  expect(result.calc).toEqual({ formula: 'input1', decimals: 2, prefix: '', suffix: '' })
  expect(result.text).toBe('1,234.50')
  expect(editor.selection).toEqual([result.id])
  expect(labelOf(result)).toBe('Calculated result')
  expect(host.querySelector(`[data-el-id="${result.id}"]`)?.textContent).toContain('1,234.50')

  // a duplicated or pasted number input takes the next free name; a radio keeps its name
  editor.select([input.id])
  editor.duplicateSelection()
  expect((editor.selectedElements[0] as FormControlElement).fieldName).toBe('input3')
  editor.select([input.id])
  editor.copySelection()
  editor.paste()
  expect((editor.selectedElements[0] as FormControlElement).fieldName).toBe('input4')
})

it('website and app Form controls add a Calculated result', async () => {
  for (const kind of ['site', 'app'] as const) {
    const { host } = await open(kind)
    const controls = [...host.querySelectorAll('[data-insert-form]')]
    const result = insertButton(host, 'result')
    expect(result?.textContent?.trim()).toBe('Calculated result')
    // at the end of the Form controls group
    expect(controls.at(-1)?.nextElementSibling).toBe(result)
    expect(host.querySelector('[data-insert-interactive="number"]')).toBeNull()

    host.querySelector<HTMLButtonElement>('[data-insert-form="number"]')!.click()
    flushSync()
    const input = editor.page.elements.at(-1) as FormControlElement
    expect(input).toMatchObject({ fieldName: 'input1', value: '0', fontSize: 16 })
    editor.updateElements([input.id], { value: '7' })
    const el = (await insert(host, 'result')) as TextElement
    expect(el).toMatchObject({ type: 'text', text: '7.00' })
    expect(el.calc?.formula).toBe('input1')
    dispose?.()
    dispose = undefined
    host.remove()
  }
})

it('design Elements has no interactive items', async () => {
  const { host } = await open('design')
  expect(host.querySelector('[data-insert-interactive]')).toBeNull()
  expect(host.querySelector('[data-insert-form]')).toBeNull()
  expect(host.textContent).not.toContain('Calculated result')
})

it('inserting an interactive element is one undo step', async () => {
  const { host } = await open('deck')
  for (const what of ['number', 'result'] as const) {
    const steps = editor.past.length
    const el = await insert(host, what)
    expect(editor.past.length).toBe(steps + 1)
    editor.undo()
    expect(editor.page.elements.some((e) => e.id === el.id)).toBe(false)
    editor.redo()
    expect(editor.page.elements.some((e) => e.id === el.id)).toBe(true)
  }
})

it('the number input toolbar edits name, label, default, step, min and max and refuses a taken name', async () => {
  const { host, button } = await open('deck')
  const first = (await insert(host, 'number')) as FormControlElement
  await insert(host, 'number')
  button('Form control').click()
  flushSync()
  type(host, 'Label', 'Price')
  type(host, 'Name', 'price')
  type(host, 'Initial value', '12.5')
  type(host, 'Step', '0.5')
  type(host, 'Min', '0')
  type(host, 'Max', '100')
  const el = () => editor.selectedElements[0] as FormControlElement
  expect(el()).toMatchObject({
    label: 'Price',
    fieldName: 'price',
    value: '12.5',
    step: 0.5,
    min: 0,
    max: 100,
  })
  // empty is no bound
  type(host, 'Max', '')
  expect(el().max).toBeUndefined()
  expect('max' in el()).toBe(false)
  // a taken name and a name that is not a word are refused, the old one kept
  const steps = editor.past.length
  const name = type(host, 'Name', first.fieldName)
  expect(el().fieldName).toBe('price')
  expect(name.value).toBe('price')
  const problem = host.querySelector('[data-name-problem]')
  expect(problem?.getAttribute('role')).toBe('status')
  expect(problem?.textContent).toContain(`“${first.fieldName}”`)
  type(host, 'Name', '2nd price')
  expect(el().fieldName).toBe('price')
  expect(host.querySelector('[data-name-problem]')?.textContent).toContain('starts with a letter')
  expect(editor.past.length).toBe(steps)
  // an empty default counts as 0
  type(host, 'Initial value', '')
  expect(el().value).toBe('')
  type(host, 'Name', 'unit_price')
  expect(el().fieldName).toBe('unit_price')
  expect(host.querySelector('[data-name-problem]')).toBeNull()
})

it("the result toolbar edits the formula, decimals, prefix and suffix and shows the formula's error", async () => {
  const { host, button } = await open('deck')
  const price = (await insert(host, 'number')) as FormControlElement
  editor.updateElements([price.id], { fieldName: 'price', value: '1000' })
  const qty = (await insert(host, 'number')) as FormControlElement
  editor.updateElements([qty.id], { fieldName: 'qty', value: '3' })
  const result = (await insert(host, 'result')) as TextElement
  flushSync()
  // the text toolbar stays beside the formula
  expect(host.querySelector('[aria-label="Decrease font size"]')).not.toBeNull()
  button('Formula').click()
  flushSync()
  expect(host.querySelector('[data-formula-inputs]')?.textContent).toContain('Inputs: price, qty')
  const text = () => (editor.page.elements.find((e) => e.id === result.id) as TextElement).text
  type(host, 'Formula', 'price * qty')
  expect(text()).toBe('3,000.00')
  type(host, 'Decimals', '0')
  type(host, 'Prefix', '¥')
  type(host, 'Suffix', ' total')
  expect(text()).toBe('¥3,000 total')
  type(host, 'Decimals', '11')
  expect((editor.selectedElements[0] as TextElement).calc?.decimals).toBe(0)

  const problem = () => host.querySelector('[data-formula-problem]')!
  expect(problem().getAttribute('role')).toBe('status')
  expect(problem().textContent?.trim()).toBe('')
  const cases: [string, string][] = [
    ['price * qtty', 'Unknown name “qtty”'],
    ['sqrt(price)', 'Unknown function “sqrt”'],
    ['abs(price, qty)', 'abs() has the wrong number of arguments'],
    ['price * ', 'The formula has a mistake near character 9'],
    ['price / (qty - 3)', 'The result is not a number'],
    ['', 'The formula is empty'],
  ]
  for (const [formula, message] of cases) {
    type(host, 'Formula', formula)
    expect(problem().textContent?.trim()).toBe(message)
    expect(text()).toBe('—')
  }
  editor.undo()
  expect((editor.selectedElements[0] as TextElement).calc?.formula).toBe('price / (qty - 3)')
})

it("a result's text does not open for typing", async () => {
  const { host } = await open('deck')
  await insert(host, 'number')
  const result = (await insert(host, 'result')) as TextElement
  editor.select([result.id])
  flushSync()
  // Enter, F2 and typing on the selected result
  for (const key of ['Enter', 'F2', '5']) {
    window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
    flushSync()
    expect(editor.editingTextId).toBeNull()
  }
  // a double-click on it
  const node = host.querySelector(`[data-el-id="${result.id}"]`)!
  node.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
  flushSync()
  expect(editor.editingTextId).toBeNull()
  // and whatever asks the store
  editor.startTextEdit(result.id)
  expect(editor.editingTextId).toBeNull()
  expect(editor.selection).toEqual([result.id])
})
