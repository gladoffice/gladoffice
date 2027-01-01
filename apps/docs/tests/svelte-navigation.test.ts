// SPDX-License-Identifier: Apache-2.0
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { mount, unmount, flushSync, tick, type ComponentProps } from 'svelte'
import { Editor, type JSONContent } from '@tiptap/core'
import { editorExtensions } from '@gladoffice/docs-core/editor/extensions'
import { translate, type StringKey } from '@gladoffice/docs-core/i18n/locale'
import NavigationPane from '../src/web-svelte/NavigationPane.svelte'
import { createComponentProps } from '@gladoffice/ui/svelte/component-props'

vi.mock('react', () => {
  throw new Error('Svelte navigation must not import React')
})
const dispose: (() => unknown)[] = []
beforeEach(() => {
  localStorage.clear()
  HTMLElement.prototype.scrollIntoView = vi.fn()
})
afterEach(async () => {
  for (const fn of dispose.splice(0).reverse()) await fn()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})
const heading = (text: string, level = 1): JSONContent => ({
  type: 'docHeading',
  attrs: { level },
  content: [{ type: 'text', text }],
})
const para = (text: string): JSONContent => ({
  type: 'docParagraph',
  content: [{ type: 'text', text }],
})
function setup() {
  const editor = new Editor({
    element: document.body.appendChild(document.createElement('div')),
    extensions: editorExtensions,
    editorProps: { handleScrollToSelection: () => true },
    content: {
      type: 'doc',
      content: [
        heading('First'),
        para('alpha one'),
        heading('Child', 2),
        para('alpha child'),
        heading('Last'),
        para('omega'),
      ],
    },
  })
  dispose.push(() => editor.destroy())
  const target = document.body.appendChild(document.createElement('div'))
  const props = createComponentProps<ComponentProps<typeof NavigationPane>>({
    editor,
    doc: editor.state.doc,
    zoom: 1,
    pageInfo: { current: 1, total: 1 },
    lang: 'en',
    onClose: vi.fn(),
  })
  const refresh = () => {
    props.doc = editor.state.doc
  }
  editor.on('transaction', refresh)
  const component = mount(NavigationPane, { target, props })
  dispose.push(() => unmount(component))
  flushSync()
  const button = (key: StringKey) =>
    [...target.querySelectorAll<HTMLButtonElement>('button')].find(
      (b) =>
        (b.querySelector('.ctx-label')?.textContent ?? b.textContent)?.trim() ===
        translate(props.lang, key),
    )!
  const row = (text: string) =>
    [...target.querySelectorAll<HTMLElement>('[role=treeitem]')].find((r) =>
      r.textContent?.includes(text),
    )!
  const menu = async (text: string) => {
    row(text).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
    await tick()
  }
  return { editor, target, props, button, row, menu }
}
it('Docs Svelte navigation jumps, collapses and restores the editor session', async () => {
  const ui = setup()
  ui.row('Child').click()
  expect(ui.editor.state.selection.$from.parent.textContent).toBe('Child')
  ui.row('First').querySelector('button')!.click()
  await tick()
  expect(ui.row('Child')).toBeUndefined()
  ui.row('First').querySelector('button')!.click()
  await tick()
  expect(ui.row('Child')).toBeDefined()
})
it('Docs Svelte navigation menus change heading levels, insert, select and delete with undo', async () => {
  const ui = setup()
  await ui.menu('Child')
  ui.button('appNavPromote').click()
  await tick()
  expect(ui.row('Child').getAttribute('aria-level')).toBe('1')
  ui.editor.commands.undo()
  await tick()
  expect(ui.row('Child').getAttribute('aria-level')).toBe('2')
  await ui.menu('First')
  ui.button('appNavSelectContent').click()
  expect(
    ui.editor.state.doc.textBetween(
      ui.editor.state.selection.from,
      ui.editor.state.selection.to,
      ' ',
    ),
  ).toContain('alpha child')
  await ui.menu('First')
  ui.button('appNavDelete').click()
  await tick()
  expect(ui.editor.state.doc.textContent).toBe('Lastomega')
  ui.editor.commands.undo()
  await tick()
  await ui.menu('Last')
  ui.button('appNavNewBefore').click()
  await tick()
  expect(ui.target.querySelectorAll('[role=treeitem]')).toHaveLength(4)
})
it('Docs Svelte navigation searches immediately, follows edits and restores its previous tab', async () => {
  const ui = setup()
  const input = ui.target.querySelector<HTMLInputElement>('input')!
  input.value = 'alpha'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await tick()
  expect(ui.target.querySelectorAll('[role=option]')).toHaveLength(2)
  expect(
    ui.editor.state.doc.textBetween(ui.editor.state.selection.from, ui.editor.state.selection.to),
  ).toBe('alpha')
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  await tick()
  expect(ui.target.querySelector('[role=tree]')).not.toBeNull()
})

it('Docs Svelte navigation reorders complete subtrees and fences read-only edits', async () => {
  const ui = setup()
  const dispatch = (element: HTMLElement, type: string, clientY = 0) => {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientY })
    Object.defineProperty(event, 'dataTransfer', { value: { setData: vi.fn() } })
    element.dispatchEvent(event)
  }
  dispatch(ui.row('First'), 'dragstart')
  dispatch(ui.row('Last'), 'dragover', 5)
  dispatch(ui.row('Last'), 'drop', 5)
  await tick()
  expect(ui.editor.state.doc.textContent).toBe('LastomegaFirstalpha oneChildalpha child')
  ui.editor.commands.undo()
  await tick()
  expect(ui.editor.state.doc.textContent).toBe('Firstalpha oneChildalpha childLastomega')
  await ui.menu('Child')
  ui.editor.setEditable(false)
  await tick()
  expect(ui.button('appNavPromote')).toBeUndefined()
  expect(ui.row('First').draggable).toBe(false)
  dispatch(ui.row('First'), 'dragstart')
  dispatch(ui.row('Last'), 'drop')
  expect(ui.editor.state.doc.textContent).toBe('Firstalpha oneChildalpha childLastomega')
  ui.button('appNavSelectContent').click()
  expect(ui.editor.state.selection.empty).toBe(false)
})
it('Docs Svelte navigation remembers width and survives unavailable storage', async () => {
  const ui = setup()
  const handle = ui.target.querySelector<HTMLElement>('.nav-pane-resizer')!
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await tick()
  expect(localStorage.getItem('gladoffice.docs.navWidth')).toBe('242')
  expect(ui.target.querySelector<HTMLElement>('.nav-pane')!.style.width).toBe('242px')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('disabled')
  })
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
  await tick()
  expect(ui.target.querySelector<HTMLElement>('.nav-pane')!.style.width).toBe('252px')
  await ui.menu('First')
  ui.button('appNavShowLevels').click()
  await tick()
  const levels = ui.target.querySelectorAll<HTMLButtonElement>('[role=menuitemradio]')
  expect(levels).toHaveLength(9)
  levels[0].click()
  await tick()
  expect(ui.target.querySelectorAll('[role=treeitem]')).toHaveLength(2)
})
it('Docs Svelte navigation grows towards the page in a right-to-left language', async () => {
  const ui = setup()
  ui.props.lang = 'ar'
  await tick()
  const pane = ui.target.querySelector<HTMLElement>('.nav-pane')!
  const handle = ui.target.querySelector<HTMLElement>('.nav-pane-resizer')!
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  await tick()
  expect(pane.style.width).toBe('242px')
  Object.defineProperty(handle, 'setPointerCapture', { value: vi.fn() })
  for (const [type, clientX] of [
    ['pointerdown', 1000],
    ['pointermove', 940],
    ['pointerup', 940],
  ] as const)
    handle.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX, bubbles: true }))
  await tick()
  expect(pane.style.width).toBe('302px')
  // only the arrow of a closed heading points on; an open one points down
  const arrow = () => ui.row('First').querySelector('.nav-twisty svg')!
  expect(arrow().matches('.mirrors')).toBe(false)
  ui.row('First').querySelector('button')!.click()
  await tick()
  expect(arrow().matches('.mirrors')).toBe(true)
})
it('Docs Svelte navigation caps saved width on phones without replacing the desktop preference', async () => {
  vi.stubGlobal('innerWidth', 390)
  localStorage.setItem('gladoffice.docs.navWidth', '560')
  const ui = setup()
  const pane = ui.target.querySelector<HTMLElement>('.nav-pane')!
  const handle = ui.target.querySelector<HTMLElement>('.nav-pane-resizer')!
  expect(pane.style.width).toBe('234px')
  expect(handle.getAttribute('aria-valuenow')).toBe('234')
  expect(handle.getAttribute('aria-valuemax')).toBe('234')
  expect(localStorage.getItem('gladoffice.docs.navWidth')).toBe('560')
  for (const [viewport, expected] of [
    [320, 192],
    [640, 560],
    [800, 560],
    [1280, 560],
    [390, 234],
  ]) {
    vi.stubGlobal('innerWidth', viewport)
    window.dispatchEvent(new Event('resize'))
    await tick()
    expect(pane.style.width).toBe(`${expected}px`)
    expect(localStorage.getItem('gladoffice.docs.navWidth')).toBe('560')
  }
  handle.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }))
  await tick()
  expect(pane.style.width).toBe('224px')
  expect(localStorage.getItem('gladoffice.docs.navWidth')).toBe('224')
  Object.defineProperty(handle, 'setPointerCapture', { value: vi.fn() })
  handle.dispatchEvent(
    new PointerEvent('pointerdown', { pointerId: 1, clientX: 224, bubbles: true }),
  )
  handle.dispatchEvent(
    new PointerEvent('pointermove', { pointerId: 1, clientX: 600, bubbles: true }),
  )
  handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1, clientX: 600, bubbles: true }))
  await tick()
  expect(pane.style.width).toBe('234px')
  expect(localStorage.getItem('gladoffice.docs.navWidth')).toBe('234')
  vi.stubGlobal('innerWidth', 1280)
  window.dispatchEvent(new Event('resize'))
  await tick()
  expect(pane.style.width).toBe('234px')
  expect(ui.editor.state.doc.textContent).toBe('Firstalpha oneChildalpha childLastomega')
})
it('Docs Svelte navigation preserves collapse and query on reopen without leaking into another editor', async () => {
  const ui = setup()
  ui.row('First').querySelector('button')!.click()
  const input = ui.target.querySelector<HTMLInputElement>('input')!
  input.value = 'alpha'
  input.dispatchEvent(new Event('input', { bubbles: true }))
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
  await tick()
  const second = document.body.appendChild(document.createElement('div'))
  const component = mount(NavigationPane, { target: second, props: ui.props })
  dispose.push(() => unmount(component))
  flushSync()
  expect(second.querySelector<HTMLInputElement>('input')!.value).toBe('alpha')
  const headingsTab = [...second.querySelectorAll<HTMLButtonElement>('[role=tab]')][0]
  headingsTab.click()
  await tick()
  expect(second.querySelectorAll('[role=treeitem]')).toHaveLength(2)
  const other = setup()
  expect(other.target.querySelector<HTMLInputElement>('input')!.value).toBe('')
  expect(other.target.querySelectorAll('[role=treeitem]')).toHaveLength(3)
})
it('Docs Svelte navigation tracks document edits and live language without losing search focus', async () => {
  vi.useFakeTimers()
  try {
    const ui = setup()
    const input = ui.target.querySelector<HTMLInputElement>('input')!
    input.focus()
    input.value = 'alpha'
    input.dispatchEvent(new Event('input', { bubbles: true }))
    await vi.advanceTimersByTimeAsync(151)
    await tick()
    expect(ui.target.querySelectorAll('[role=option]')).toHaveLength(2)
    ui.editor.commands.insertContentAt(ui.editor.state.doc.content.size - 1, ' alpha')
    await vi.advanceTimersByTimeAsync(151)
    await tick()
    expect(ui.target.querySelectorAll('[role=option]')).toHaveLength(3)
    ui.props.lang = 'fr'
    await tick()
    expect(document.activeElement).toBe(input)
    expect(input.value).toBe('alpha')
    expect(input.getAttribute('placeholder')).toBe(translate('fr', 'appNavSearch'))
  } finally {
    vi.useRealTimers()
  }
})

it('Docs Svelte navigation demotes headings, inserts after and expands or collapses every branch', async () => {
  const ui = setup()
  await ui.menu('Child')
  ui.button('appNavDemote').click()
  await tick()
  expect(ui.row('Child').getAttribute('aria-level')).toBe('3')
  await ui.menu('First')
  ui.button('appNavCollapseAll').click()
  await tick()
  expect(ui.row('Child')).toBeUndefined()
  await ui.menu('First')
  ui.button('appNavExpandAll').click()
  await tick()
  expect(ui.row('Child')).toBeDefined()
  await ui.menu('Last')
  ui.button('appNavNewAfter').click()
  await tick()
  expect(ui.editor.state.doc.lastChild?.type.name).toBe('docHeading')
  expect(ui.editor.state.doc.lastChild?.attrs.level).toBe(1)
  expect(ui.target.querySelectorAll('[role=treeitem]')).toHaveLength(4)
})
it('Docs Svelte navigation opens heading menus from the keyboard and closes on Escape', async () => {
  const ui = setup()
  const row = ui.row('Child')
  row.focus()
  row.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'F10', shiftKey: true, bubbles: true, cancelable: true }),
  )
  await tick()
  await tick()
  expect(ui.target.querySelector('[role=menu]')).not.toBeNull()
  const first = ui.target.querySelector<HTMLButtonElement>('[role=menuitem]')!
  expect(document.activeElement).toBe(first)
  first.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }),
  )
  expect(document.activeElement).toBe(ui.button('appNavDemote'))
  document.activeElement!.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
  )
  await tick()
  expect(ui.target.querySelector('[role=menu]')).toBeNull()
  // Escape returns focus to the heading row the menu was opened from
  expect(document.activeElement).toBe(ui.row('Child'))
})
