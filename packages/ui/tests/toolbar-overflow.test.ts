// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import { afterEach, expect, it, vi } from 'vitest'
import { createRawSnippet, flushSync, mount, tick, unmount } from 'svelte'
import ToolbarOverflow, { fitGroups, type ToolbarGroup } from '../src/svelte/ToolbarOverflow.svelte'

// docs/spec/shell.md, Editor families: a row that never wraps folds its trailing groups
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

/** jsdom lays nothing out: each group and the row get the widths the test gives them */
function render(groups: ToolbarGroup[], groupWidth: number, rowWidth: number) {
  const observers: (() => void)[] = []
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(private callback: () => void) {
        observers.push(() => this.callback())
      }
      observe() {}
      disconnect() {}
    },
  )
  const width = { row: rowWidth }
  const target = document.body.appendChild(document.createElement('div'))
  const proto = HTMLElement.prototype
  const rect = vi.spyOn(proto, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    const w = this.hidden ? 0 : this.dataset.toolbarGroup ? groupWidth : 28
    return { width: w, height: 28, top: 0, left: 0, right: w, bottom: 28, x: 0, y: 0 } as DOMRect
  })
  const client = vi.spyOn(proto, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement,
  ) {
    return this.classList.contains('gladoffice-toolbar-overflow') ? width.row : 0
  })
  const component = mount(ToolbarOverflow, {
    target,
    props: { groups, label: 'Tools', moreLabel: 'More' },
  })
  dispose.push(() => {
    void unmount(component)
    rect.mockRestore()
    client.mockRestore()
    vi.unstubAllGlobals()
  })
  flushSync()
  const resize = (to: number) => {
    width.row = to
    for (const fire of observers) fire()
    flushSync()
  }
  return { target, resize }
}

const group = (id: string, label: string, run = () => {}): ToolbarGroup => ({
  id,
  content: createRawSnippet(() => ({
    render: () => `<button type="button" aria-label="${label}">${label}</button>`,
  })),
  items: () => [{ label, run }],
})

it('fitGroups keeps every group that fits, with room for More when one folds', () => {
  expect(fitGroups([50, 50, 50], 150, 28)).toBe(3)
  expect(fitGroups([50, 50, 50], 149, 28)).toBe(2)
  expect(fitGroups([50, 50, 50], 127, 28)).toBe(1)
  expect(fitGroups([50, 50, 50], 77, 28)).toBe(0)
})

it('trailing toolbar groups fold into the More menu when the row is too narrow', () => {
  const zoom = vi.fn()
  const { target, resize } = render(
    [group('edit', 'Cut'), group('record', 'Record'), group('zoom', 'Zoom in', zoom)],
    100,
    400,
  )
  const shown = () =>
    [...target.querySelectorAll<HTMLElement>('[data-toolbar-group]')]
      .filter((g) => !g.hidden)
      .map((g) => g.dataset.toolbarGroup)
  const more = () => target.querySelector<HTMLButtonElement>('.gladoffice-toolbar-more')!
  expect(shown()).toEqual(['edit', 'record', 'zoom'])
  expect(more().hidden).toBe(true)
  // the first group has no divider before it; the others do
  const groups = target.querySelectorAll('[data-toolbar-group]')
  expect(groups[0]!.querySelector('.gladoffice-tool-separator')).toBeNull()
  expect(groups[1]!.querySelector('.gladoffice-tool-separator')).not.toBeNull()

  resize(250)
  expect(shown()).toEqual(['edit', 'record'])
  expect(more().hidden).toBe(false)
  expect(more().getAttribute('aria-label')).toBe('More')
  more().click()
  flushSync()
  const menu = target.querySelector<HTMLElement>('.gladoffice-menu[role="menu"]')!
  const rows = [...menu.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')]
  expect(rows.map((row) => row.textContent?.trim())).toEqual(['Zoom in'])
  expect(document.activeElement).toBe(rows[0])
  rows[0]!.click()
  flushSync()
  expect(zoom).toHaveBeenCalledOnce()
  expect(target.querySelector('.gladoffice-menu')).toBeNull()
  // chosen with the keyboard (a click without a press), the focus goes back to More
  expect(document.activeElement).toBe(more())

  // narrower: the groups fold from the end, the menu lists them in order with dividers
  resize(150)
  expect(shown()).toEqual(['edit'])
  more().click()
  flushSync()
  const panel = target.querySelector<HTMLElement>('.gladoffice-menu')!
  expect([...panel.children].map((row) => row.getAttribute('role'))).toEqual([
    'menuitem',
    'separator',
    'menuitem',
  ])
  // Escape closes it and gives the focus back to More
  panel.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  flushSync()
  expect(target.querySelector('.gladoffice-menu')).toBeNull()
  expect(document.activeElement).toBe(more())

  // wide again: everything comes back
  resize(400)
  expect(shown()).toEqual(['edit', 'record', 'zoom'])
  expect(more().hidden).toBe(true)
})

it('each group carries its content width on the element', () => {
  const { target } = render([group('edit', 'Cut'), group('zoom', 'Zoom in')], 100, 400)
  for (const element of target.querySelectorAll<HTMLElement>('[data-toolbar-group]'))
    expect(element.style.width).toBe('max-content')
})

it('a folded group is fitted with the row gap of the fit, not of its last measure', () => {
  // folded while the row had no gap yet (WebKit's late stylesheet), then the gap arrives
  const { target, resize } = render(
    [group('edit', 'Cut'), group('record', 'Record'), group('zoom', 'Zoom in')],
    100,
    250,
  )
  const shown = () => target.querySelectorAll('[data-toolbar-group]:not([hidden])').length
  expect(shown()).toBe(2)
  target.querySelector<HTMLElement>('.gladoffice-toolbar-overflow')!.style.columnGap = '10px'
  resize(325)
  expect(shown()).toBe(2)
  resize(330)
  expect(shown()).toBe(3)
})

it('a folded command that is disabled is a disabled row', () => {
  const { target, resize } = render(
    [
      group('edit', 'Cut'),
      {
        ...group('zoom', 'Zoom in'),
        items: () => [{ label: 'Zoom in', disabled: true, run() {} }],
      },
    ],
    100,
    400,
  )
  resize(150)
  target.querySelector<HTMLButtonElement>('.gladoffice-toolbar-more')!.click()
  flushSync()
  expect(target.querySelector<HTMLButtonElement>('.gladoffice-menu button')!.disabled).toBe(true)
})

it('the focus goes to More with the group it is in, and back into the row once More goes', async () => {
  const { target, resize } = render([group('edit', 'Cut'), group('zoom', 'Zoom in')], 100, 400)
  const button = (name: string) =>
    target.querySelector<HTMLButtonElement>(`[aria-label="${name}"]`)!
  button('Zoom in').focus()
  resize(150)
  await tick()
  expect(document.activeElement).toBe(button('More'))
  resize(400)
  await tick()
  expect(document.activeElement).toBe(button('Zoom in'))
  // a group that stays keeps it
  button('Cut').focus()
  resize(150)
  await tick()
  expect(document.activeElement).toBe(button('Cut'))
})

it('a menu open while groups fold or unfold closes, and its button takes the focus', async () => {
  const { target, resize } = render(
    [group('a', 'Cut'), group('b', 'Gain'), group('c', 'Zoom')],
    100,
    150,
  )
  const more = target.querySelector<HTMLButtonElement>('.gladoffice-toolbar-more')!
  more.click()
  flushSync()
  const last = [...target.querySelectorAll<HTMLElement>('[role=menuitem]')].at(-1)!
  last.focus()
  // the row grows, but folds as before: the menu stays
  resize(160)
  await tick()
  expect(document.activeElement).toBe(last)
  resize(250)
  await tick()
  expect(target.querySelector('[role=menu]')).toBeNull()
  expect(document.activeElement).toBe(more)
})
