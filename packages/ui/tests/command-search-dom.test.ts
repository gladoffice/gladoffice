// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import './setup-popover'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import MenuBar, { type MenuBarMenu } from '../src/svelte/MenuBar.svelte'
import { domSource } from '../src/command-search/dom'
import { commandlessControls } from './command-guard'

// docs/spec/command-search.md, The index and the adapters: the generic adapter
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

function editor() {
  const root = document.body.appendChild(document.createElement('div'))
  root.innerHTML = `
    <div class="gladoffice-file-menu"><button class="gladoffice-file-menu-trigger">File</button></div>
    <div class="gladoffice-quick-access"><button data-command="quick.undo" aria-label="Undo"></button></div>
    <div class="bar"></div>
    <div role="toolbar" aria-label="Format">
      <button data-command="text.bold" aria-label="Fett" title="Fett (Ctrl+B)"></button>
      <button data-command="text.clear" title="Clear all"></button>
      <button data-command="text.style" aria-haspopup="menu">Styles</button>
      <select data-command="text.font" aria-label="Font"></select>
      <button data-command="text.strike" aria-label="Strike" disabled></button>
      <div data-toolbar-group="more" hidden><button data-command="text.code" aria-label="Code"></button></div>
      <div hidden><button data-command="text.gone" aria-label="Gone"></button></div>
    </div>
    <div role="tablist"><button role="tab" id="tab-home">Home</button></div>
    <div role="tabpanel" aria-labelledby="tab-home">
      <div role="group" aria-label="Paragraph"><button data-command="para.left" aria-label="Align left" data-tip="Align left" data-tip-kbd="Ctrl+L"></button></div>
    </div>`
  const run = vi.fn()
  const menus: MenuBarMenu[] = [
    {
      id: 'edit',
      label: 'Bearbeiten',
      entries: () => [
        { label: 'Fett', command: 'text.bold', run },
        { label: 'Alles löschen', command: 'edit.clear', run },
      ],
    },
  ]
  const component = mount(MenuBar, {
    target: root.querySelector('.bar')!,
    props: { label: 'Menu', menus },
  })
  dispose.push(() => void unmount(component))
  flushSync()
  const source = domSource({
    editor: 'test',
    root: () => root,
    menus: () => [{ bar: '.bar nav', menus }],
    dictionaries: () => [
      [
        { bold: 'Fett', menu: { edit: 'Bearbeiten' } },
        { bold: 'Bold', menu: { edit: 'Edit' } },
      ],
    ],
    noRun: ['edit.clear', 'text.clear'],
    fileItems: () => [
      {
        label: 'Export',
        command: 'file.export',
        children: [{ label: 'PDF', command: 'file.export.pdf' }, { label: 'Nameless' }],
      },
    ],
    more: () => [
      { id: 'view.zoom', name: 'Zoom', path: [], shortcut: 'Ctrl+0', place: 'shortcut' },
    ],
  })
  return { root, source, run }
}

it('the generic adapter lists drawn controls and menu rows with their names, places and Run', async () => {
  const { source } = editor()
  const commands = await source.commands()
  const byId = Object.fromEntries(commands.map((command) => [command.id, command]))
  // a menu row and a button with one id: shown in its menu; English by the dictionaries
  expect(byId['text.bold']).toEqual({
    id: 'text.bold',
    name: 'Fett',
    nameEn: 'Bold',
    path: ['Bearbeiten'],
    place: 'menu',
    direct: true,
  })
  expect(byId['edit.clear']!.direct).toBe(false)
  // a button named by its tooltip, its key from it; destructive without asking: no Run
  expect(byId['text.clear']).toEqual({
    id: 'text.clear',
    name: 'Clear all',
    path: ['Format'],
    place: 'toolbar',
  })
  // a menu's button only opens what holds the commands, and a value picker is chosen in place
  expect(byId['text.style']!.direct).toBeUndefined()
  expect(byId['text.font']!.direct).toBeUndefined()
  expect(byId['text.strike']!.disabled).toBe(true)
  // folded into More: listed; hidden otherwise: not
  expect(byId['text.code']).toBeDefined()
  expect(byId['text.gone']).toBeUndefined()
  // a ribbon control: its tab and group as its path
  // its ScreenTip's key line is its shortcut
  expect(byId['para.left']).toMatchObject({
    path: ['Home', 'Paragraph'],
    place: 'ribbon',
    shortcut: 'Ctrl+L',
  })
  // the shared parts are not the editor's
  expect(byId['quick.undo']).toBeUndefined()
  expect(byId['view.zoom']!.place).toBe('shortcut')
  // a File submenu's rows, drawn only while open, from the File menu's own items
  expect(byId['file.export.pdf']).toEqual({
    id: 'file.export.pdf',
    name: 'PDF',
    path: ['File', 'Export'],
    place: 'menu',
    direct: true,
  })
})

it('the generic adapter reveals a menu row, a drawn control, and nothing for an unknown id', async () => {
  const { root, source, run } = editor()
  await source.commands()
  const row = await source.reveal('edit.clear')
  expect(row?.getAttribute('data-command')).toBe('edit.clear')
  expect(row?.closest('.gladoffice-menu')).not.toBeNull()
  expect(run).not.toHaveBeenCalled()
  expect(await source.reveal('para.left')).toBe(root.querySelector('[data-command="para.left"]'))
  expect(await source.reveal('nothing')).toBeNull()
})

it("a menu button's rows are the commands: reveal opens its menu with ArrowDown and returns the row", async () => {
  const root = document.body.appendChild(document.createElement('div'))
  // a tool group's button: no command of its own, its menu drawn only while open
  root.innerHTML = `<div role="toolbar" aria-label="Tools"><button class="group" aria-haspopup="menu" aria-expanded="false" aria-label="Lasso"></button></div>`
  const opener = root.querySelector<HTMLButtonElement>('.group')!
  let opened = 0
  opener.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowDown') return
    opened++
    opener.setAttribute('aria-expanded', 'true')
    root.insertAdjacentHTML(
      'beforeend',
      `<div role="menu"><button role="menuitemradio" data-command="tool.lasso">Lasso</button><button role="menuitemradio" data-command="tool.polygon">Polygonal lasso</button></div>`,
    )
  })
  const row = (id: string, name: string) => ({
    id,
    name,
    path: ['Tools'],
    place: 'toolbar' as const,
    direct: true,
  })
  const source = domSource({
    editor: 'test',
    root: () => root,
    menuRows: () => [
      {
        opener: '.group',
        commands: [row('tool.lasso', 'Lasso'), row('tool.polygon', 'Polygonal lasso')],
      },
    ],
  })
  const commands = await source.commands()
  // the rows, Run included; the button is no command
  expect(commands.map((c) => [c.id, c.direct])).toEqual([
    ['tool.lasso', true],
    ['tool.polygon', true],
  ])
  const found = await source.reveal('tool.polygon')
  expect(found?.textContent).toBe('Polygonal lasso')
  expect(found?.closest('[role="menu"]')).not.toBeNull()
  // an open menu is not opened again
  await source.reveal('tool.lasso')
  expect(opened).toBe(1)
})

it('commandlessControls lists the shown named buttons and menu items without a command id', () => {
  // docs/spec/command-search.md, Acceptance: the guard every editor's tests run
  const root = document.body.appendChild(document.createElement('div'))
  root.innerHTML = `
    <div class="gladoffice-file-menu"><button class="gladoffice-file-menu-trigger">File</button>
      <div class="gladoffice-file-menu-panel"><button role="menuitem" data-command="file-menu.save">Save</button><button role="menuitem">Export design</button></div></div>
    <div class="gladoffice-command-search"><button>Run</button></div>
    <div class="bar"><button class="gladoffice-menubar-button" aria-haspopup="menu">Edit</button></div>
    <button data-command="text.bold" aria-label="Bold"><span role="button" aria-label="inside">x</span></button>
    <button aria-label="Mute" class="mute"></button>
    <button class="row" title="A row of a list"></button>
    <button data-picker aria-label="Colour"></button>
    <div role="tablist"><button role="tab">Insert</button></div>
    <button><svg></svg></button>
    <button></button>
    <div hidden><button aria-label="Hidden"></button></div>
    <div role="menu"><div role="menuitemcheckbox">Grid</div></div>`
  // the File menu's own row without an id, the Mute button, the list row and the menu item; not
  // the nameless buttons, the hidden one, the picker, the search's popover or the openers
  expect(commandlessControls(root)).toEqual([
    expect.stringContaining('Export design'),
    expect.stringContaining('Mute'),
    expect.stringContaining('A row of a list'),
    expect.stringContaining('Grid'),
  ])
  // an exception names its selector and says why; without a reason it is refused
  expect(
    commandlessControls(root, [
      { selector: '.row, .mute', reason: 'a row of a list, and a per-track control' },
    ]).length,
  ).toBe(2)
  expect(() => commandlessControls(root, [{ selector: '.row', reason: ' ' }])).toThrow('no reason')
})
