// SPDX-License-Identifier: Apache-2.0
/** @vitest-environment jsdom */
import './setup-popover'
import { afterEach, expect, it, vi } from 'vitest'
import { flushSync, mount, unmount } from 'svelte'
import FileMenu from '../src/FileMenu.svelte'
import QuickAccess from '../src/QuickAccess.svelte'
import {
  findControls,
  findControlsIn,
  showControl,
  showControlIn,
} from '../src/command-search/assistant'
import { domSource } from '../src/command-search/dom'
import { revealInToolbar } from '../src/command-search/reveal'
import type { CommandSearchSource } from '../src/command-search/types'
import type { FoundControl, Reply } from '@gladoffice/platform'

// docs/spec/command-search.md, The assistant asks where
/** the editor control RPC's answers: the value, or the error's code */
const answer = <T>(reply: Reply<T>) => (reply.ok ? reply.value : reply.code)
const find = async (root: Node | undefined, query: string, limit?: number) =>
  answer(await findControls(root, { query, limit }))
const show = async (root: Node | undefined, id: string) => answer(await showControl(root, { id }))
const dispose: (() => void)[] = []
afterEach(() => {
  for (const cleanup of dispose.splice(0)) cleanup()
  document.body.replaceChildren()
})

/** An editor's row: File, quick access with its search, and a toolbar. */
function editor() {
  const bold = vi.fn()
  const row = document.body.appendChild(document.createElement('div'))
  row.className = 'gladoffice-file-row'
  const toolbar = document.createElement('div')
  const button = toolbar.appendChild(document.createElement('button'))
  button.dataset.command = 'home.bold'
  button.textContent = 'B'
  button.onclick = bold
  const source: CommandSearchSource = {
    editor: 'test',
    commands: () => [
      {
        id: 'home.bold',
        name: 'Bold',
        path: ['Home', 'Font'],
        shortcut: 'Ctrl+B',
        place: 'ribbon',
        direct: true,
      },
      { id: 'home.boldest', name: 'Boldest text style', path: ['Home'], place: 'ribbon' },
      { id: 'edit.all', name: 'Select all', path: [], shortcut: 'Ctrl+A', place: 'shortcut' },
      { id: 'edit.special', name: 'Paste special', path: [], place: 'context' },
      { id: 'panel.gone', name: 'Hidden panel', path: ['Panel'], place: 'panel' },
    ],
    reveal: (id) => (id === 'home.bold' ? revealInToolbar(toolbar, id) : null),
  }
  const file = mount(FileMenu, {
    target: row,
    props: { lang: 'en', onOpen: () => {}, onSave: () => {}, onSaveAs: () => {} },
  })
  const quick = mount(QuickAccess, {
    target: row,
    props: {
      lang: 'en',
      onSave: () => {},
      onUndo: () => {},
      onRedo: () => {},
      search: () => source,
    },
  })
  row.append(toolbar)
  dispose.push(() => [file, quick].forEach((part) => void unmount(part)))
  flushSync()
  return { row, button, bold }
}

it(
  "the assistant finds a control by the command search's ranking, with its names, path and place",
  { timeout: 30_000 },
  async () => {
    editor()
    const found = (await find(document.body, 'bold', 5)) as FoundControl[]
    // exact name first, then the prefix match
    expect(found.map((control) => control.id)).toEqual(['home.bold', 'home.boldest'])
    expect(found[0]).toEqual({
      id: 'home.bold',
      name: 'Bold',
      path: ['Home', 'Font'],
      shortcut: 'Ctrl+B',
      place: 'ribbon',
    })
    // the shared rows are in the index: the File menu and quick access
    const save = (await find(document.body, 'save', 5)) as FoundControl[]
    expect(save.map((control) => control.id)).toContain('quick.save')
    expect(await find(document.body, 'bold', 1)).toHaveLength(1)
    // ten by default; a query or a limit out of range
    expect(await find(document.body, ' ')).toBe('invalid')
    expect(await find(document.body, 'b'.repeat(257))).toBe('invalid')
    expect(await find(document.body, 'bold', 500)).toHaveLength(2)
  },
)

it('a control that is asked to run is pressed once where it lives, and says when it is not there', async () => {
  const view = editor()
  const run = async (id: string) => answer(await showControl(document.body, { id, run: true }))
  expect(await run('home.bold')).toMatchObject({ shown: true })
  expect(view.bold).toHaveBeenCalledOnce()
  expect(await run('panel.gone')).toMatchObject({ shown: false, outcome: 'unavailable' })
  expect(await run('no.such')).toBe('invalid')
})

it('the assistant shows a control as a row does: it is revealed and spotlit, and nothing runs', async () => {
  const view = editor()
  const shown = await show(document.body, 'home.bold')
  expect(shown).toMatchObject({ id: 'home.bold', shown: true, outcome: 'shown' })
  expect(view.button.hasAttribute('data-spotlight')).toBe(true)
  expect(document.activeElement).toBe(view.button)
  expect(view.bold).not.toHaveBeenCalled()
  // an id the index does not hold, and no id at all
  expect(await show(document.body, 'nothing.here')).toBe('invalid')
  expect(await show(document.body, '')).toBe('invalid')
})

it('the assistant hears the note of a shortcut-only, a context-only and an unavailable command', async () => {
  const view = editor()
  expect(await show(document.body, 'edit.all')).toMatchObject({
    shown: false,
    outcome: 'shortcut',
    note: 'Shortcut: Ctrl+A',
  })
  expect(await show(document.body, 'edit.special')).toMatchObject({
    shown: false,
    outcome: 'context',
    note: 'In the right-click menu',
  })
  expect(await show(document.body, 'panel.gone')).toMatchObject({
    shown: false,
    outcome: 'unavailable',
    note: 'Not available here right now',
  })
  // the person sees the same note under the Search commands button
  expect(view.row.querySelector('.gladoffice-command-search-note')?.textContent).toBe(
    'Not available here right now',
  )
})

it('an editor without quick access has no controls index', async () => {
  const viewer = document.body.appendChild(document.createElement('div'))
  viewer.innerHTML = '<button data-command="viewer.zoom">Zoom</button>'
  expect(await find(viewer, 'zoom', 5)).toBe('unsupported')
  expect(await show(viewer, 'viewer.zoom')).toBe('unsupported')
  // an editor that is not drawn has no root
  expect(await find(undefined, 'zoom')).toBe('unsupported')
  // a quick access drawn elsewhere is not this root's; one taken away is forgotten
  editor()
  expect(await find(viewer, 'bold', 5)).toBe('unsupported')
  for (const cleanup of dispose.splice(0)) cleanup()
  expect(await find(document.body, 'bold', 5)).toBe('unsupported')
})

it('the generic adapter reads a control whose stable id is its command id, and shows it', async () => {
  const header = document.body.appendChild(document.createElement('header'))
  header.innerHTML =
    '<button id="ai-button" aria-label="AI assistant"></button><a id="settings-button" role="button" aria-label="Settings" href="#settings"></a><button id="tab-1" role="tab">Report</button>'
  const target = {
    source: domSource({
      editor: 'shell',
      root: () => document.body,
      byId: 'header :is(button, a)[id]:not([role="tab"])',
    }),
    group: null,
    lang: 'en',
  }
  const found = await findControlsIn(target, 'assistant', 5)
  expect(found.map((control) => control.id)).toEqual(['ai-button'])
  expect((await findControlsIn(target, 'report', 5)).map((control) => control.id)).toEqual([])
  const shown = await showControlIn(target, 'settings-button')
  expect(shown).toMatchObject({ id: 'settings-button', name: 'Settings', shown: true })
  expect(header.querySelector('#settings-button')!.hasAttribute('data-spotlight')).toBe(true)
})
