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
