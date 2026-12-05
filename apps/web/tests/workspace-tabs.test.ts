// SPDX-License-Identifier: Apache-2.0
// @vitest-environment jsdom
// Reordering tabs (docs/spec/shell.md, Header › Tabs › Reordering): the strip and the
// saved session follow the new order; the editor panels never move, so no frame reloads.
import { beforeEach, expect, it, vi } from 'vitest'

vi.mock('@gladoffice/platform', async (original) => ({
  ...(await original<object>()),
  platform: {
    settings: { get: async (_key: string, fallback: unknown) => fallback, set: vi.fn() },
    files: { recent: async () => [] },
    autosave: { list: async () => [] },
  },
}))
vi.mock('../src/lib/theme.svelte', () => ({ theme: { choice: 'light', effective: 'light' } }))
vi.mock('../src/lib/notices.svelte', () => ({ notify: vi.fn() }))
vi.mock('../src/lib/dialogs.svelte', () => ({}))
vi.mock('../src/lib/ui.svelte', () => ({ ui: {} }))
vi.mock('../src/i18n/runtime.svelte', () => ({ t: (key: string) => key, currentLang: () => 'en' }))
vi.mock('../src/prefetch', () => ({
  prefetchEditor: vi.fn(),
  downloadEditor: vi.fn(async () => {}),
}))

let workspace: typeof import('../src/lib/workspace.svelte')
beforeEach(async () => {
  vi.resetModules()
  vi.stubGlobal(
    '$state',
    Object.assign((value: unknown) => value, { raw: (value: unknown) => value }),
  )
  workspace = await import('../src/lib/workspace.svelte')
})

it('moving a tab reorders the strip but not the panels', () => {
  const [a, b, c] = (['docs', 'sheets', 'code'] as const).map((kind) =>
    workspace.createTab(kind, undefined, undefined, false),
  )
  const titles = (tabs: { kind: string }[]) => tabs.map((tab) => tab.kind)
  workspace.moveTab(c!, 0)
  expect(titles(workspace.workspace.tabs)).toEqual(['code', 'docs', 'sheets'])
  workspace.moveTab(c!, 5)
  expect(titles(workspace.workspace.tabs)).toEqual(['docs', 'sheets', 'code'])
  workspace.moveTab(a!, 1)
  expect(titles(workspace.workspace.tabs)).toEqual(['sheets', 'docs', 'code'])
  // the panels stay in the order the tabs were opened
  expect(workspace.panelOrder()).toEqual([a, b, c])
})

it('a new Slides tab starts a named 16:9 deck', () => {
  const tab = workspace.createTab('slides', undefined, undefined, false)
  expect(tab.blank).toEqual({ width: 1920, height: 1080, kind: 'deck', name: 'untitled_slides' })
  expect(tab.title).toBe('untitled_slides')
  // an opened deck and a template are not blank
  const template = workspace.createTab('slides', undefined, undefined, false, 'pitch')
  expect(template.blank).toBeUndefined()
})

it('records editor use when a tab is created, not when a session restores one', async () => {
  localStorage.removeItem('gladoffice.shell.editorUse')
  const { usedEditors } = await import('../src/editor-use')
  workspace.createTab('music', undefined, undefined, false)
  expect(usedEditors()).toEqual(['music'])
  const saved = { id: 'restored', kind: 'pdf', title: 'a.pdf', dirty: false }
  workspace.createTab('pdf', undefined, saved as never, false)
  expect(usedEditors()).toEqual(['music'])
  localStorage.removeItem('gladoffice.shell.editorUse')
})

it('an item taken during a close that fails stays only in the tab; a later close opens nothing', async () => {
  // review r8 P2: the recovery copy cannot be removed, the tab stays with the edit
  const refused = vi.fn()
  vi.doMock('../src/lib/library-fallback', () => ({ libraryItemRefused: refused }))
  const tab = workspace.createTab('pdf', undefined, undefined, false)
  tab.dirty = true
  const taken = { library: 'sounds', sound: 'click', name: 'Click' } as const
  let fail = true
  vi.spyOn(tab.recovery, 'discard').mockImplementation(async () => {
    // the editor answers library-taken while the recovery copy is removed
    tab.libraryTakenWhileClosing.push(taken)
    if (fail) throw new Error('disk full')
  })
  expect(await workspace.closeTab(tab, { discard: true })).toBeUndefined()
  expect(tab.closed).toBeFalsy()
  expect(tab.libraryTakenWhileClosing).toEqual([])
  fail = false
  vi.mocked(tab.recovery.discard).mockImplementation(async () => {})
  expect(await workspace.closeTab(tab, { discard: true })).toBeDefined()
  await new Promise((settle) => setTimeout(settle, 10))
  expect(refused).not.toHaveBeenCalled()
  vi.doUnmock('../src/lib/library-fallback')
})

it('a library item its editor never answered opens apart when the tab closes', async () => {
  // review r4 P2: a PDF closed while the picture decoded; its frame can no longer refuse
  const refused = vi.fn()
  vi.doMock('../src/lib/library-fallback', () => ({ libraryItemRefused: refused }))
  const tab = workspace.createTab('pdf', undefined, undefined, false)
  const item = { library: 'sounds', sound: 'pop', name: 'Pop' } as const
  tab.libraryPending.set('i1', item)
  // and one its editor took while the close ran (review r7)
  const taken = { library: 'sounds', sound: 'click', name: 'Click' } as const
  tab.libraryTakenWhileClosing.push(taken)
  expect(await workspace.closeTab(tab)).toBeDefined()
  await vi.waitFor(() => expect(refused).toHaveBeenCalledTimes(2))
  // both in the background: a close never takes the user elsewhere (review r8)
  expect(refused.mock.calls).toEqual([
    [item, false],
    [taken, false],
  ])
  expect(tab.libraryPending.size).toBe(0)
  vi.doUnmock('../src/lib/library-fallback')
})
